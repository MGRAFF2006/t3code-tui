/** One open thread: a live subscription while it is open, turned into plain values at most 30 times a second. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { hasPendingMergeBack } from "@t3tools/client-runtime/state/thread-workflows";
import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { appThreadOpens } from "@t3tools/client-runtime/state/thread-search";
import { createThreadVisitTracker } from "@t3tools/client-runtime/state/thread-visits";
import {
  EMPTY_ENVIRONMENT_THREAD_STATE,
  threadErrorText,
} from "@t3tools/client-runtime/state/threads";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { modelSelectionsEqual } from "@t3tools/shared/model";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts/providerPolicy";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { linkedIssues } from "./areas/issues/rows.ts";
import { linkActions } from "./areas/pulls/links.ts";
import { linkedPullRequests } from "./areas/pulls/rows.ts";
import { historyActions, webUrl } from "./areas/rewind/live.ts";
import { type ThreadCore, threadActions } from "./thread-actions.ts";
import type { Atoms } from "./atoms.ts";
import { toolImages } from "./areas/attachments/live.ts";
import { handOffOf, offersOf } from "./areas/links/view.ts";
import { askActions } from "./areas/asks/live.ts";
import { guestActions } from "./areas/guests/live.ts";
import { shareOf, waitingGuests } from "./areas/guests/view.ts";
import { failedMessage, watchNext } from "./areas/next/live.ts";
import type { AttachmentFiles } from "./attachments.ts";
import { watchSetup } from "./areas/setup/live.ts";
import { detailText, patchText } from "./detail.ts";
import { commandResult, done, failure } from "./errors.ts";
import { createEntries } from "./entries.ts";
import { createFeed } from "./feed.ts";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import { hasModel, modelLabel } from "./models.ts";
import type { Picks } from "./picks.ts";
import type { Outbox } from "./outbox.ts";
import { backgroundOf, mergeTargetOf, parentOf } from "./relatives.ts";
import { wokeAt } from "./rows.ts";
import type { Sender } from "./send.ts";
import type { Uploads } from "./uploads.ts";
import { createSignal, keep } from "./signal.ts";
import type { ChildRequest, ModelChoice, OpenThread, Signal, ThreadRef } from "./types.ts";
import { liveRunsOf, threadControls } from "./view.ts";
import type { LiveThread } from "./worker/protocol.ts";

const FRAME_MS = 33;
/**
 * Older pages stay in memory until five minutes after the thread closes; client-runtime has no way to let go of them
 * earlier. An entry takes about 7 kB with short messages, so this is some 35 MB.
 */
const MAX_LOADED_ITEMS = 5_000;

export interface ThreadServices {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  /** Removes a draft whose text reached the agent without becoming a message. */
  readonly discardDraft: (key: string, text: string) => void;
  readonly outbox: Outbox;
  readonly picks: Picks;
  readonly sender: Sender;
  readonly uploads: Uploads;
  /** A file for a message, copied here. */
  readonly keepFile: AttachmentFiles["add"];
  readonly hostLabel: (environmentId: EnvironmentId) => string;
  readonly models: (
    ref: ThreadRef,
    projectId: () => OrchestrationV2ThreadProjection["thread"]["projectId"] | null,
    current: () => ModelSelection | null,
  ) => Signal<ReadonlyArray<ModelChoice>> & {
    readonly refresh: () => void;
    readonly close: () => void;
  };
}

/** The row of the thread learns of a link before or after the thread itself. */
const linksOf = (
  shell: EnvironmentThreadShell | null,
  data: OrchestrationV2ThreadProjection | null,
) => ({
  pullRequests: shell?.source.pullRequests ?? data?.thread.pullRequests ?? [],
  issues: shell?.source.issues ?? data?.thread.issues ?? [],
});

/** The newest thing in a projection, so that a result is only seen when it was part of what was drawn. */
const newestTime = (data: OrchestrationV2ThreadProjection): number =>
  Math.max(
    data.updatedAt.epochMilliseconds,
    ...data.runs.slice(-3).map((run) => run.completedAt?.epochMilliseconds ?? 0),
  );

/**
 * T3's visit tracker for one thread, but it only learns what the person has seen: the interface may be a few updates
 * behind the server, and a result nobody saw must stay unread.
 */
const visitsOf = ({ atoms }: ThreadServices, ref: ThreadRef, seenAtom: Atom.Atom<number>) =>
  createThreadVisitTracker({
    threadOpens: appThreadOpens,
    threadShellAtom: () =>
      Atom.make((get) => {
        const shell = get(atoms.threadShells.threadShellAtom(ref));
        const seen = get(seenAtom);
        if (shell === null || seen === 0) return null;
        const at = (iso: string | null | undefined) => Date.parse(iso ?? "");
        return {
          ...shell,
          updatedAt: at(shell.updatedAt) > seen ? new Date(seen).toISOString() : shell.updatedAt,
          latestRun: at(shell.latestRun?.completedAt) > seen ? null : shell.latestRun,
          wokeAt: wokeAt(shell, new Date().toISOString()),
        };
      }),
    sessionGenerationAtom: atoms.catalog.sessionGenerationAtom,
    visit: atoms.commands.visit,
  })(ref);

export function openThread(services: ThreadServices, ref: ThreadRef): LiveThread {
  const { atoms, registry, outbox } = services;
  const { environmentId, threadId } = ref;
  const host = () => services.hostLabel(environmentId);
  const feed = createFeed();
  // Revisions start at the time, so that they never repeat after the worker started again.
  const entries = createEntries(environmentId, Date.now() * 1_000);
  const stateAtom = atoms.threads.stateAtom(environmentId, threadId);
  const shellAtom = atoms.threadShells.threadShellAtom(ref);
  const phaseAtom = atoms.presentations.connectionPhaseAtom(environmentId);
  const knowsFreshAtom = Atom.make(
    (get) =>
      get(atoms.server.configValueAtom(environmentId))?.environment.capabilities.freshContext ===
      true,
  );
  const providersAtom = atoms.server.providersValueAtom(environmentId);
  const childInputsAtom = atoms.threadShells.childThreadInputsAtom(ref);
  const children = () =>
    registry.get(childInputsAtom).map((child): ChildRequest => {
      const childRef = { environmentId: child.environmentId, threadId: child.id };
      // The shared list keeps an old shell while only the kind of its request changed.
      const now = registry.get(atoms.threadShells.threadShellAtom(childRef)) ?? child;
      return {
        ref: childRef,
        name: formatSubagentDisplayTitle(now.title),
        kind: now.hasPendingApprovals
          ? "approval"
          : now.source.pendingRuntimeRequest?.userOnly === true
            ? "secret"
            : "question",
      };
    });
  /** Keeps those children loaded while this thread is open. */
  const warmed = new Map<string, () => void>();
  const warm = () => {
    const wanted = new Map(
      registry
        .get(childInputsAtom)
        .map((child) => [
          `${child.environmentId}:${child.id}`,
          atoms.threads.stateAtom(child.environmentId, child.id),
        ]),
    );
    for (const [key, stop] of warmed)
      if (!wanted.has(key)) {
        stop();
        warmed.delete(key);
      }
    for (const [key, atom] of wanted) if (!warmed.has(key)) warmed.set(key, registry.mount(atom));
  };
  let loadingEarlier = false;
  /** A model of another provider replaces the running session, so it waits for the next message. */
  const pick = (): ModelSelection | null => {
    const chosen = services.picks.get(ref);
    const current = projection()?.thread.modelSelection;
    return chosen && current && modelSelectionsEqual(chosen, current) ? null : chosen;
  };
  /** Set when the machine does not have it any more. */
  const lostPick = (): ModelSelection | null => {
    const chosen = pick();
    const providers = registry.get(providersAtom) ?? [];
    return chosen !== null && providers.length > 0 && !hasModel(providers, chosen) ? chosen : null;
  };
  /** The one that is chosen, or the one that a message still on its way takes along. */
  const pickedModel = (): ModelSelection | null =>
    (lostPick() === null ? pick() : null) ??
    (mine().findLast(
      (entry) => entry.start === null && entry.problem === null && entry.modelSelection !== null,
    )?.modelSelection as ModelSelection | undefined) ??
    null;

  const lastSeen = Date.parse(registry.get(shellAtom)?.lastVisitedAt ?? "");
  const seenAt = Number.isNaN(lastSeen) ? null : lastSeen;
  const canSaveRules = () => {
    const session = AsyncResult.getOrElse(
      registry.get(atoms.session.sessionStateAtom(environmentId)),
      () => null,
    );
    return session !== null && sessionGrantsScope(session, AuthSettingsWriteScope);
  };

  const mine = () =>
    outbox
      .get()
      .filter((entry) => entry.environmentId === environmentId && entry.threadId === threadId);
  /** The server does not know a thread yet whose first message has not arrived. */
  const notCreated = () => mine().some((entry) => entry.start !== null);
  const threadState = () =>
    stopState === null
      ? EMPTY_ENVIRONMENT_THREAD_STATE
      : AsyncResult.getOrElse(registry.get(stateAtom), () => EMPTY_ENVIRONMENT_THREAD_STATE);
  const projection = () => Option.getOrNull(threadState().data);
  const connected = () => registry.get(phaseAtom) === "connected";

  const setup = watchSetup(services, ref, projection, () => changed());
  const ahead = watchNext(services, ref, () => changed());

  const read = (previous?: OpenThread): OpenThread => {
    const state = threadState();
    const preparing = setup.read();
    const data = Option.getOrNull(state.data);
    const shell = registry.get(shellAtom);
    const providers = registry.get(providersAtom) ?? [];
    const source = data?.thread ?? shell;
    const starting = mine().find((entry) => entry.start !== null);
    const lost = lostPick();
    const model =
      pickedModel() ??
      source?.modelSelection ??
      (starting?.modelSelection as ModelSelection | null | undefined);
    const live = state.status === "live" && connected();
    const {
      interruptibleRunId: _run,
      resumableRunId: _resumable,
      tasks,
      changes,
      queued,
      ...controls
    } = data
      ? threadControls(data, canSaveRules())
      : {
          interruptibleRunId: null,
          resumableRunId: null,
          resumable: null,
          running: false,
          runningSince: null,
          tasks: null,
          changes: [],
          requests: [],
          queued: [],
          queuePaused: false,
          deliveries: ["send" as const],
          contextUsedPercent: null,
        };
    const known = new Set(data?.messages.map((message) => message.id as string));
    const next: OpenThread = {
      ref,
      title: source?.title ?? starting?.start?.title ?? previous?.title ?? "",
      freshness: live ? "live" : "cached",
      loading: data === null && Option.isNone(state.error) && state.status !== "deleted",
      problem:
        state.status === "deleted"
          ? "This thread was deleted."
          : Option.match(state.error, {
              onNone: () =>
                lost &&
                `${modelLabel(providers, lost)} is gone. Messages go to ${model ? modelLabel(providers, model) : "the old model"} now.`,
              onSome: (error) => threadErrorText(error),
            }),
      entries: entries.build({
        rows: data
          ? feed.build({ projection: data, hasEarlier: state.history.hasMoreHistory, providers })
          : [],
        groupTime: feed.groupTime,
        liveRuns: liveRunsOf(data ?? { runs: [] }),
        setup: preparing,
        answers: new Map(data?.runtimeRequests.map((request) => [request.id, request])),
        tasks,
        changes,
        queued,
        unconfirmed: mine()
          .filter((entry) => !known.has(entry.id))
          .map(({ id, text, attachments, problem, attempted, claimed, createdAt }) => ({
            id,
            text,
            attachments,
            state:
              problem !== null
                ? ("refused" as const)
                : claimed
                  ? ("sending" as const)
                  : attempted
                    ? ("uncertain" as const)
                    : ("waiting" as const),
            problem,
            createdAt: Date.parse(createdAt),
          })),
      }),
      hasEarlier: state.history.hasMoreHistory,
      loadingEarlier,
      upTo: live && data ? newestTime(data) : 0,
      seenAt,
      ...controls,
      childRequests: children(),
      guests: waitingGuests(data?.thread ?? null),
      share: shareOf(data?.thread ?? null),
      canStartFresh: registry.get(knowsFreshAtom) && (data?.messages.length ?? 0) > 0,
      freshStarts:
        data?.runs.flatMap(({ freshContext, userMessageId }) =>
          freshContext === true ? [userMessageId] : [],
        ) ?? [],
      settings: {
        model: model ?? ({ instanceId: "", model: "" } as unknown as ModelSelection),
        modelLabel: model ? modelLabel(providers, model) : "",
        runtimeMode: source?.runtimeMode ?? DEFAULT_RUNTIME_MODE,
        interactionMode: source?.interactionMode ?? "default",
      },
      webUrl: webUrl(services, ref),
      pullRequests: linkedPullRequests(
        linksOf(shell, data).pullRequests,
        environmentId,
        (data?.thread ?? shell)?.projectId ?? ("" as never),
      ),
      issues: linkedIssues(linksOf(shell, data).issues, environmentId),
      background: backgroundOf(data, shell, environmentId),
      parent: parentOf(services, ref, data?.thread ?? shell?.source ?? null),
      setup: preparing?.setup ?? null,
      canRetryTurn:
        !controls.running && failedMessage(data) !== null && preparing?.setup.canRetry !== true,
      suggestedPrompt: ahead.suggestedPrompt(data),
      goal: ahead.goal(controls.running),
      offers: data ? offersOf(data) : [],
      handOff: data ? handOffOf(data.thread) : null,
      mergeTarget: mergeTargetOf(data, environmentId),
      mergeWaiting: hasPendingMergeBack(threadId, data?.contextTransfers),
    };
    if (previous === undefined) return next;
    // Entries keep their own identity; comparing them again would only cost time.
    const { entries: rows, ...rest } = next;
    const { entries: shownRows, ...shown } = previous;
    const kept = Object.fromEntries(
      Object.entries(rest).map(([key, value]) => [
        key,
        keep(shown[key as keyof typeof shown], value),
      ]),
    ) as typeof rest;
    return rows === shownRows &&
      Object.keys(rest).every(
        (key) => kept[key as keyof typeof rest] === shown[key as keyof typeof rest],
      )
      ? previous
      : { ...kept, entries: rows };
  };

  let stopState: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let emittedAt = 0;
  let closed = false;
  const stops: Array<() => void> = [];
  const state = createSignal(read());
  const models = services.models(
    ref,
    () => projection()?.thread.projectId ?? registry.get(shellAtom)?.projectId ?? null,
    () => pickedModel() ?? projection()?.thread.modelSelection ?? null,
  );

  const emit = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (closed) return;
    emittedAt = performance.now();
    setup.follow();
    ahead.follow();
    const before = state.get();
    state.set(read(before));
    if (state.get().settings.model !== before.settings.model) models.refresh();
  };
  const changed = () => {
    if (closed || timer !== null) return;
    timer = setTimeout(emit, Math.max(0, FRAME_MS - (performance.now() - emittedAt)));
  };
  const attach = () => {
    if (stopState !== null || notCreated()) return;
    stopState = registry.subscribe(stateAtom, changed);
    changed();
  };
  stops.push(
    // A thread found by search or among a subagent's relatives is not in the list the server sends.
    atoms.families.mount(registry, environmentId, threadId),
    registry.subscribe(atoms.session.preparedConnectionValueAtom(environmentId), changed),
    registry.subscribe(shellAtom, changed),
    registry.subscribe(phaseAtom, changed),
    registry.subscribe(knowsFreshAtom, changed),
    registry.subscribe(
      childInputsAtom,
      () => {
        queueMicrotask(warm);
        changed();
      },
      { immediate: true },
    ),
    () => {
      for (const stop of warmed.values()) stop();
      warmed.clear();
    },
    registry.subscribe(providersAtom, changed),
    services.picks.revision.subscribe(changed),
    outbox.subscribe(() => {
      attach();
      changed();
    }),
  );
  attach();
  emit();

  const loadWork = (anchors: ReadonlyArray<string>) => {
    for (const workAnchorId of anchors)
      void runAtomCommand(
        registry,
        atoms.commands.loadEarlierHistory,
        { environmentId, input: { threadId, workAnchorId } },
        { reportFailure: false },
      );
  };

  /** How much of the thread the person has seen, in the server's time. */
  const seenAtom = Atom.make(0).pipe(Atom.keepAlive);
  let stopVisit: (() => void) | null = null;
  const hidden = () => {
    stopVisit?.();
    stopVisit = null;
  };

  const core: ThreadCore = {
    ref,
    state,
    projection,
    projectionAtom: stateAtom,
    connected,
    refresh: emit,
    pickedModel,
    pickModel: (selection) => {
      services.picks.set(ref, selection);
      if (closed) return;
      emit();
      models.refresh();
    },
    tookModel: (selection) => {
      const chosen = services.picks.get(ref);
      if (chosen === null) return;
      // Somebody may have chosen another one while it was on its way.
      const isIt =
        selection === null ? lostPick() !== null : modelSelectionsEqual(chosen, selection);
      if (isIt) core.pickModel(null);
    },
  };

  /** T3 leaves long texts and outputs out until someone opens them. */
  const wholeItem = async (activity: ThreadFeedActivity) => {
    const { item, sourceThreadId, sourceItemId } = activity.projectedItem;
    // The text of an edit never comes by itself, and T3 does not count it here.
    return activity.fetchesDetail || item.type === "file_change"
      ? fetchItem(item, sourceThreadId, sourceItemId)
      : item;
  };
  const fetchItem = async (
    item: OrchestrationV2TurnItem,
    sourceThreadId: ThreadId,
    sourceItemId: OrchestrationV2TurnItem["id"],
  ) => {
    const fetched = await executeAtomQuery(
      registry,
      atoms.orchestration.turnItem({
        environmentId,
        input: {
          threadId: sourceThreadId,
          itemId: sourceItemId,
          revision: turnItemDetailRevision(item),
        },
      }),
      { reportFailure: false },
    );
    return fetched._tag === "Success" ? fetched.value.item : null;
  };

  return {
    get: state.get,
    subscribe: state.subscribe,
    models,
    hidden,
    seen: (upTo) => {
      if (closed || upTo === 0) return;
      registry.set(seenAtom, Math.max(registry.get(seenAtom), upTo));
      stopVisit ??= registry.mount(visitsOf(services, ref, seenAtom));
    },
    toggle: (key) => {
      const fold = entries.foldOf(key);
      if (fold === null) return;
      loadWork(feed.toggle(fold));
      emit();
    },
    foldUpdates: (on) => {
      feed.foldUpdates(on);
      emit();
    },
    loadEarlier: async () => {
      if (loadingEarlier || !state.get().hasEarlier) return done;
      if ((projection()?.visibleTurnItems.length ?? 0) >= MAX_LOADED_ITEMS)
        return failure(
          "That is as far back as this client keeps at once. Search for older messages instead.",
        );
      loadingEarlier = true;
      emit();
      const result = await runAtomCommand(
        registry,
        atoms.commands.loadEarlierHistory,
        { environmentId, input: { threadId } },
        { reportFailure: false },
      );
      loadingEarlier = false;
      emit();
      if (result._tag === "Success" && result.value._tag === "error")
        return failure(result.value.message);
      return commandResult(result, host(), "Earlier messages could not be loaded.");
    },
    images: async (key) => {
      const activity = entries.activityOf(key);
      const item = activity && (await wholeItem(activity));
      const data = projection();
      return activity && item
        ? toolImages(
            services,
            environmentId,
            activity,
            item,
            data?.thread.worktreePath ??
              (data &&
                registry.get(
                  atoms.projects.projectAtom({ environmentId, projectId: data.thread.projectId }),
                )?.workspaceRoot) ??
              null,
          )
        : failure("This image is not here any more.");
    },
    detail: async (key) => {
      const activity = entries.activityOf(key);
      const item = activity && (await wholeItem(activity));
      return (activity && item && detailText(activity, item)) || null;
    },
    proposedChange: async (requestId) => {
      const data = projection();
      const native = data?.runtimeRequests.find(({ id }) => id === requestId)?.nativeRequestRef;
      // The request and the call it is about carry the agent's own number of that call.
      const item = data?.turnItems.find(
        ({ type, nativeItemRef }) =>
          type === "file_change" && native != null && nativeItemRef?.nativeId === native.nativeId,
      );
      if (item === undefined) return { ok: true, patch: null };
      const whole = await fetchItem(item, item.threadId, item.id);
      return whole === null
        ? failure("The change could not be loaded. Try again.")
        : { ok: true, patch: patchText(whole) };
    },
    ...setup.actions,
    ...askActions(services, ref, projection),
    ...guestActions(services, ref, projection),
    dismissSuggestedPrompt: () => ahead.dismiss(projection()),
    ...threadActions(services, core),
    ...historyActions(services, core),
    ...linkActions(services, ref, () =>
      linksOf(registry.get(atoms.threadShells.threadShellAtom(ref)), projection()),
    ),
    close: () => {
      if (closed) return;
      closed = true;
      hidden();
      if (timer !== null) clearTimeout(timer);
      stopState?.();
      models.close();
      setup.close();
      ahead.close();
      for (const stop of stops) stop();
    },
  };
}
