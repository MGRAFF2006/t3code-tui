/** The overview from client-runtime's shells, with T3's own order and status rules. */
import { threadSearchRecency } from "@t3tools/client-runtime/state/thread-search";
import { threadRecentUse } from "@t3tools/shared/paletteSearch";
import { compareSemverVersions } from "@t3tools/shared/semver";
import t3Package from "../../../../packages/contracts/package.json" with { type: "json" };
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  type EnvironmentThreadShell,
  resolveThreadWorkingStartedAt,
} from "@t3tools/client-runtime/state/models";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  createMemoizedSectionThreadSorters,
  createMemoizedSettledThreadSorter,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { getThreadListOrderedSection } from "@t3tools/client-runtime/state/thread-list";
import { computeThreadMoveAvailability } from "@t3tools/client-runtime/state/thread-order";
import {
  hasUnseenRunFailure,
  isThreadWokeUnseen,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  AuthEnvironmentScope,
  AuthTerminalReadScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import { forkedFrom } from "./relatives.ts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { ListedAtom } from "./areas/settled/live.ts";
import { shownPullRequest } from "./areas/pulls/rows.ts";
import type { OutboxEntry } from "./outbox.ts";
import { changedAt, observeReturns, returnedAtom, withPlaces } from "./list-order.ts";
import { threadLink } from "./areas/rewind/live.ts";
import { modelLabel } from "./models.ts";
import type { Atoms } from "./atoms.ts";
import { isReplacement } from "./replaced.ts";
import { errorSentence, hostAnswers, hostProblem, hostSilence } from "./errors.ts";
import { keep, keepRows } from "./signal.ts";
import type { Host, Overview, Project, ThreadRow } from "./types.ts";
import { readableTitle } from "./title.ts";

const time = (iso: string | null | undefined): number | null => {
  const ms = Date.parse(iso ?? "");
  return Number.isNaN(ms) ? null : ms;
};

/** Older servers name fewer rights, and T3 knows which of them include the newer ones. */
const rightsOf = (session: Parameters<typeof sessionGrantsScope>[0] | null): Host["rights"] =>
  session && AuthEnvironmentScope.literals.filter((scope) => sessionGrantsScope(session, scope));

export const wokeAt = (thread: EnvironmentThreadShell, now: string): string | null => {
  const at = threadWokeAt(thread, { now });
  return isThreadWokeUnseen({
    wokeAt: at,
    settled: thread.settledOverride === "settled",
    lastVisitedAt: thread.lastVisitedAt,
    latestRunCompletedAt: thread.latestRun?.completedAt ?? null,
  })
    ? at
    : null;
};

export const PHASES = {
  // Only before the first attempt; turned-off machines are not listed.
  available: "connecting",
  offline: "offline",
  connecting: "connecting",
  reconnecting: "reconnecting",
  connected: "connected",
  error: "blocked",
  unsupported: "blocked",
} as const satisfies Record<string, Host["phase"]>;

/** Whether every machine that answers told its threads. One that is away, maybe for days, must not hold up the others. */
export const isWhole = <H extends Pick<Host, "phase">>(
  hosts: ReadonlyArray<H>,
  hasTold: (host: H) => boolean,
): boolean =>
  hosts.length === 0 ||
  (hosts.some(hasTold) &&
    hosts.every((host) => hasTold(host) || !["connecting", "connected"].includes(host.phase)));

/** Every thread this client holds, also those the settled shelf does not list yet. */
export interface Searchable {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly rowOf: (thread: EnvironmentThreadShell) => ThreadRow;
}

export function createOverviewAtom(input: {
  readonly atoms: Atoms;
  /** Bumped when a snooze ends. */
  readonly clockAtom: Atom.Atom<number>;
  /** Messages that wait on this computer. */
  readonly unsentAtom: Atom.Atom<ReadonlyArray<OutboxEntry>>;
  readonly onNextWake: (at: string | null) => void;
  readonly initial: Overview;
  /** The id of this computer's own server, once it has one. */
  readonly localId: () => string | undefined;
  /** Settled rows wait until everything above them is loaded. */
  readonly listedAtom: ListedAtom;
}): { readonly overviewAtom: Atom.Atom<Overview>; readonly searchable: () => Searchable } {
  const { atoms } = input;
  const hasScope = (get: Atom.AtomContext, id: EnvironmentId, scope: AuthEnvironmentScope) => {
    const session = AsyncResult.getOrElse(get(atoms.session.sessionStateAtom(id)), () => null);
    return session !== null && sessionGrantsScope(session, scope);
  };
  let localId: string | undefined;
  let lookedFor = -1;
  let runningTerminals: ReadonlySet<string> = new Set();
  const runningTerminalsAtom = Atom.make((get) => {
    const running = new Set<string>();
    for (const environmentId of enabledEnvironmentIds(get(atoms.catalog.catalogValueAtom))) {
      if (get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected") continue;
      if (!hasScope(get, environmentId, AuthTerminalReadScope)) continue;
      const terminals = AsyncResult.getOrElse(
        get(atoms.terminals.metadata({ environmentId, input: null })),
        () => [],
      );
      for (const terminal of terminals)
        if (terminal.hasRunningSubprocess) running.add(`${environmentId}:${terminal.threadId}`);
    }
    if (
      running.size !== runningTerminals.size ||
      [...running].some((key) => !runningTerminals.has(key))
    )
      runningTerminals = running;
    return runningTerminals;
  });

  /** T3 does not keep when a machine was last there, so this client notes when a connection ends. */
  const contact = new Map(
    input.initial.hosts.map(({ environmentId, lastContact }) => [
      environmentId as string,
      { connected: false, last: lastContact },
    ]),
  );
  const lastContactOf = (environmentId: string, phase: Host["phase"]): number | null => {
    const known = contact.get(environmentId) ?? { connected: false, last: null };
    const connected = phase === "connected";
    if (known.connected !== connected)
      contact.set(environmentId, {
        connected,
        // oxlint-disable-next-line effecttsgo/global-date -- atoms run outside an Effect runtime
        last: connected ? null : Date.now(),
      });
    return contact.get(environmentId)?.last ?? null;
  };
  const sortSections = createMemoizedSectionThreadSorters<EnvironmentThreadShell>();
  const sortSettled = createMemoizedSettledThreadSorter<EnvironmentThreadShell>();
  let shown = input.initial;
  let searchable: Searchable = {
    threads: [],
    rowOf: () => {
      throw new Error("There are no threads yet.");
    },
  };

  /** Threads whose first message left, until their machine tells of them. Without it their row would be gone for a moment. */
  const leaving = new Map<string, ThreadRow>();

  const overviewAtom = Atom.make((get): Overview => {
    get(input.clockAtom);
    // oxlint-disable-next-line effecttsgo/global-date -- atoms run outside an Effect runtime
    const now = new Date().toISOString();
    const catalog = get(atoms.catalog.catalogValueAtom);
    if (!catalog.isReady) {
      const failed = get(atoms.catalog.catalogAtom);
      if (failed._tag === "Failure")
        shown = keep(shown, {
          ...shown,
          problem: errorSentence(
            Cause.squash(failed.cause),
            "This machine",
            "The saved machines could not be read.",
          ),
        });
      return shown;
    }
    // What was never sent there would be out of sight with it.
    const keepsWords = new Set(get(input.unsentAtom).map((entry) => entry.environmentId));
    const isHidden = (id: EnvironmentId) => get(atoms.outlivedAtom).has(id) && !keepsWords.has(id);
    const environmentIds = [...enabledEnvironmentIds(catalog)].filter((id) => !isHidden(id));
    // The first start of a server writes its id, which can be after this client started.
    if (localId === undefined && environmentIds.length !== lookedFor) {
      lookedFor = environmentIds.length;
      localId = input.localId();
    }
    const hosts = environmentIds.map((environmentId): Host => {
      const view = get(atoms.presentations.presentationAtom(environmentId));
      const label =
        view?.serverConfig?.environment.label ??
        catalog.entries.get(environmentId)?.target.label ??
        environmentId;
      const version = view?.serverConfig?.environment.serverVersion;
      const phase = PHASES[view?.connection.phase ?? "connecting"];
      const connection = AsyncResult.getOrElse(
        get(atoms.catalog.stateAtom(environmentId)),
        () => null,
      );
      const failure = connection?.lastFailure;
      return {
        environmentId,
        label,
        local: environmentId === localId,
        phase,
        signIn:
          phase === "blocked" &&
          (failure?.reason === "authentication" || failure?.reason === "permission"),
        replaced: isReplacement(failure),
        problem: view === null ? null : hostProblem(label, view.connection, failure?.failureCause),
        silence: view === null ? null : hostSilence(label, view.connection),
        answers: view !== null && hostAnswers(view.connection),
        retryAt: connection?.retryAt ?? null,
        lastContact: lastContactOf(environmentId, phase),
        notice:
          version !== undefined && compareSemverVersions(version, t3Package.version) > 0
            ? `T3 on ${label} is newer than this client. Some entries may be missing.`
            : null,
        rights: rightsOf(
          AsyncResult.getOrElse(get(atoms.session.sessionStateAtom(environmentId)), () => null),
        ),
        web:
          Option.getOrNull(get(atoms.session.preparedConnectionValueAtom(environmentId)))
            ?.httpBaseUrl ?? null,
      };
    });
    const labels = new Map(hosts.map((host) => [host.environmentId, host.label]));
    const counts = new Map<string, number>();
    const shells = get(atoms.threadShells.navigationThreadShellsAtom).filter(
      ({ environmentId }) => !isHidden(environmentId),
    );
    for (const thread of shells) {
      const key = `${thread.environmentId}:${thread.projectId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const projects = get(atoms.projects.projectsAtom)
      .filter(({ environmentId }) => !isHidden(environmentId))
      .map((project): Project => ({
        environmentId: project.environmentId,
        id: project.id,
        title: project.title,
        path: project.workspaceRoot,
        scratch: isScratchProject(
          project,
          get(atoms.server.configValueAtom(project.environmentId))?.scratchWorkspaceRoot,
        ),
        pinned: project.pinnedAt != null,
        archived: project.archivedAt != null,
        threads: counts.get(`${project.environmentId}:${project.id}`) ?? 0,
        repository: project.repositoryIdentity == null ? null : true,
      }));
    const projectTitles = new Map(
      projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
    );
    const terminals = get(runningTerminalsAtom);
    get(returnedAtom);
    const order = observeReturns(get(atoms.threadShells.navigationThreadShellsAtom));
    const list = partitionThreadList({
      threads: shells,
      ...order,
      now,
      delegatedUnderParent: get(atoms.threadShells.delegatedUnderParentAtom),
      sortSections,
      sortSettled,
    });
    input.onNextWake(list.nextSnoozeWakeAt);

    const reorderable = new Set(
      hosts.flatMap(({ environmentId, phase }) => (phase === "connected" ? [environmentId] : [])),
    );
    const inOrder = withPlaces(shells);
    const moves = new Map(
      (["pinned", "active"] as const).flatMap((section) => [
        ...computeThreadMoveAvailability({
          allThreads: inOrder,
          ordered: getThreadListOrderedSection({ threads: inOrder, section, now }),
          section,
          reorderableEnvironmentIds: reorderable,
        }),
      ]),
    );
    const addresses = new Map(hosts.map(({ environmentId, web }) => [environmentId, web ?? null]));

    const outbox = new Set(
      get(input.unsentAtom).map(({ environmentId, threadId }) => `${environmentId}:${threadId}`),
    );

    const row = (
      thread: EnvironmentThreadShell,
      shelf: ThreadRow["shelf"],
      pinned: boolean,
    ): ThreadRow => {
      const key = `${thread.environmentId}:${thread.id}`;
      const status = resolveThreadListRowStatus(thread);
      return {
        ref: { environmentId: thread.environmentId, threadId: thread.id },
        key,
        title: readableTitle(thread.title),
        projectId: thread.projectId,
        projectTitle: projectTitles.get(`${thread.environmentId}:${thread.projectId}`) ?? "",
        hostLabel: labels.get(thread.environmentId) ?? "",
        status,
        moves: {
          up: moves.get(key)?.canMoveUp === true,
          down: moves.get(key)?.canMoveDown === true,
        },
        titleRunning: thread.titleRegeneration != null,
        autoSettle: thread.autoSettleDisabledAt == null,
        group: thread.group
          ? {
              id: thread.group.id,
              name: thread.group.name,
              color:
                thread.group.icon && "color" in thread.group.icon ? thread.group.icon.color : null,
            }
          : null,
        tags: thread.source.tags ?? [],
        link: threadLink(addresses.get(thread.environmentId) ?? null, {
          environmentId: thread.environmentId,
          threadId: thread.id,
        }),
        // `handoffBlocked` alone is also set while T3 compacts an idle thread, or while a wake for a pull
        // request waits. The first needs a completed last run, the second would be the last run itself.
        paused:
          thread.source.handoffBlocked === true &&
          thread.source.status === "interrupted" &&
          thread.source.activeRunId === null &&
          (thread.source.activityRunStatus ?? null) === null,
        // Nothing but the recovery after a restart ends a turn that ran this way; Stop makes it "interrupted".
        cutOff:
          thread.source.status === "cancelled" &&
          (thread.source.latestRunStartedAt ?? null) !== null &&
          thread.source.latestRunStopRequested !== true &&
          thread.source.activeRunId === null &&
          (thread.source.activityRunStatus ?? null) === null,
        unsent: false,
        ...(outbox.has(key) && { waitsHere: true }),
        // The other clients keep this rule in their apps; client-runtime only has the shell field.
        planReady:
          status === "ready" &&
          thread.interactionMode === "plan" &&
          thread.hasActionableProposedPlan,
        unread:
          (status === "ready" && hasUnseenCompletion(thread)) ||
          (status === "failed" && hasUnseenRunFailure(thread)),
        woke: status === "ready" && wokeAt(thread, now) !== null,
        pinned,
        shelf,
        snoozedUntil: shelf === "snoozed" ? time(thread.snoozedUntil) : null,
        terminalRunning: terminals.has(key),
        // The interface knows its boxes and fills this in.
        hasDraft: false,
        branch: thread.branch,
        worktree: thread.worktreePath,
        forkedFrom: forkedFrom(thread.environmentId, thread.source),
        model: thread.modelSelection,
        modelLabel: modelLabel(
          get(atoms.server.providersValueAtom(thread.environmentId)) ?? [],
          thread.modelSelection,
        ),
        createdAt: time(thread.createdAt) ?? 0,
        pullRequest: shownPullRequest(thread.source.pullRequests),
        updatedAt: changedAt(thread),
        usedAt: threadRecentUse(threadSearchRecency(thread)),
        runningSince:
          status === "working" || status === "preparing"
            ? time(resolveThreadWorkingStartedAt(thread))
            : status === "waiting"
              ? time(thread.latestRun?.completedAt)
              : null,
      };
    };
    const known = new Set(shells.map((thread) => `${thread.environmentId}:${thread.id}`));
    /** Threads that begin with a message still waiting here. Their machine has no row for them. */
    const waitingHere = get(input.unsentAtom).flatMap((entry): ReadonlyArray<ThreadRow> => {
      const { start } = entry;
      const environmentId = entry.environmentId as EnvironmentId;
      const key = `${environmentId}:${entry.threadId}`;
      if (start === null || known.has(key) || !labels.has(environmentId)) return [];
      const model = entry.modelSelection as ThreadRow["model"];
      const at = time(entry.createdAt) ?? 0;
      const row: ThreadRow = {
        ref: { environmentId, threadId: entry.threadId as ThreadRow["ref"]["threadId"] },
        key,
        title: readableTitle(start.title),
        projectId: start.projectId as ThreadRow["projectId"],
        projectTitle: projectTitles.get(`${environmentId}:${start.projectId}`) ?? "",
        hostLabel: labels.get(environmentId) ?? "",
        status: entry.problem === null ? "ready" : "failed",
        moves: { up: false, down: false },
        titleRunning: false,
        autoSettle: true,
        group: null,
        tags: [],
        link: null,
        paused: false,
        cutOff: false,
        unsent: true,
        planReady: false,
        unread: false,
        woke: false,
        pinned: false,
        shelf: "active",
        snoozedUntil: null,
        terminalRunning: false,
        hasDraft: false,
        branch: start.folder?.branch ?? start.worktree?.baseBranch ?? null,
        worktree: start.folder?.worktreePath ?? null,
        forkedFrom: null,
        model,
        modelLabel: modelLabel(get(atoms.server.providersValueAtom(environmentId)) ?? [], model),
        createdAt: at,
        usedAt: at,
        pullRequest: null,
        updatedAt: at,
        runningSince: null,
      };
      // Only one that left and was not refused goes on without its message here. Every other one was dropped.
      if (entry.attempted && entry.problem === null)
        leaving.set(key, { ...row, unsent: false, status: "preparing" });
      else leaving.delete(key);
      return [row];
    });
    const here = new Set(waitingHere.map(({ key }) => key));
    for (const key of leaving.keys()) if (known.has(key)) leaving.delete(key);
    const unsent = [
      ...waitingHere,
      ...[...leaving.values()].filter(
        ({ key, ref }) => !here.has(key) && labels.has(ref.environmentId),
      ),
    ];
    const shelves = new Map<EnvironmentThreadShell, ThreadRow["shelf"]>([
      ...list.snoozedThreads.map((thread) => [thread, "snoozed"] as const),
      ...list.settledThreads.map((thread) => [thread, "settled"] as const),
    ]);
    const pinned = new Set(list.pinnedThreads);
    searchable = {
      threads: list.searchableThreads,
      rowOf: (thread) => row(thread, shelves.get(thread) ?? "active", pinned.has(thread)),
    };
    const isListed = get(input.listedAtom);
    const live = isWhole(
      hosts,
      ({ environmentId }) => get(atoms.shellStatusAtom(environmentId)) === "live",
    );
    // A machine that never loaded anything has no rows; until then the last run's rows stay.
    const waiting =
      !live &&
      list.visibleThreads.length === 0 &&
      hosts.some((host) => host.phase === "connecting");
    shown = keep(shown, {
      problem: null,
      freshness: live ? "live" : "cached",
      hosts: keepRows(shown.hosts, hosts, (host) => host.environmentId),
      projects: waiting
        ? shown.projects
        : keepRows(shown.projects, projects, (item) => `${item.environmentId}:${item.id}`),
      threads: waiting
        ? shown.threads
        : keepRows(
            shown.threads,
            [
              ...list.pinnedThreads.map((thread) => row(thread, "active", true)),
              ...unsent.toReversed(),
              ...list.activeThreads.map((thread) => row(thread, "active", false)),
              ...list.snoozedThreads.map((thread) => row(thread, "snoozed", false)),
              ...list.settledThreads
                .filter(isListed)
                .map((thread) => row(thread, "settled", false)),
            ],
            (item) => item.key,
          ),
    });
    return shown;
  });
  return { overviewAtom, searchable: () => searchable };
}
