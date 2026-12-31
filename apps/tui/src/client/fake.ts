/** A T3Client without a server: fixed data, no clock, no network. Screens and their tests run on it. */
// oxlint-disable effecttsgo/global-timers -- a plain fake outside any Effect runtime
import {
  EnvironmentId,
  type RuntimeRequestId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { fakeAgents } from "./areas/agents/fake.ts";
import { fakeDiffs } from "./areas/diffs/fake.ts";
import { type FakeFiles, fakeFiles } from "./areas/files/fake.ts";
import { fakeGit } from "./areas/git/fake.ts";
import { fakeAttachments } from "./areas/attachments/fake.ts";
import type { Goal } from "./areas/next/types.ts";
import { startFakeSetup } from "./areas/setup/fake.ts";
import { fakeClones } from "./areas/clone/fake.ts";
import { fakeWorktrees } from "./areas/worktrees/fake.ts";
import { fakeRepositories } from "./areas/repositories/fake.ts";
import { fakeStash } from "./areas/stash/fake.ts";
import { fakeLines } from "./areas/lines/fake.ts";
import { fakeLinks, type LinkControls, NO_OFFERS } from "./areas/links/fake.ts";
import { arrange, fakeManage, PLAIN } from "./areas/manage/fake.ts";
import { fakeAccess } from "./areas/access/fake.ts";
import { fakeDevices } from "./areas/devices/fake.ts";
import { fakeGuides } from "./areas/guide/fake.ts";
import { fakeScripts } from "./areas/scripts/fake.ts";
import { fakeTools } from "./areas/tools/fake.ts";
import { fakeSecrets } from "./areas/secrets/fake.ts";
import { fakeAgentSettings } from "./areas/agent-settings/fake.ts";
import { fakeAcp } from "./areas/acp/fake.ts";
import { fakeVoice } from "./areas/voice/fake.ts";
import { fakeForges } from "./areas/forges/fake.ts";
import { fakeTrackers } from "./areas/trackers/fake.ts";
import { fakePrices } from "./areas/prices/fake.ts";
import { fakeServices } from "./areas/services/fake.ts";
import { fakeEarlier } from "./areas/earlier/fake.ts";
import { fakeDiagnostics } from "./areas/diagnostics/fake.ts";
import { fakeGuests, type GuestControls } from "./areas/guests/fake.ts";
import { fakeLinked } from "./areas/linked/fake.ts";
import { fakePlacement } from "./areas/placement/fake.ts";
import { fakePreviews } from "./areas/previews/fake.ts";
import { fakeStorage } from "./areas/storage/fake.ts";
import { fakeForwards } from "./areas/forwards/fake.ts";
import { fakeSchedule } from "./areas/schedule/fake.ts";
import { fakeWorkflows } from "./areas/workflows/fake.ts";
import {
  type FakeDefinitions,
  fakeWorkflowDefinitions,
} from "./areas/workflows/definitions-fake.ts";
import { fakeKnown, type KnownControls } from "./areas/known/fake.ts";
import { fakeMachines, type MachineControls } from "./areas/machines/fake.ts";
import { fakeProviders, type ProviderControls } from "./areas/providers/fake.ts";
import { fakePrompts } from "./areas/prompts/fake.ts";
import { fakeUsage } from "./areas/usage/fake.ts";
import { fakeYear } from "./areas/year/fake.ts";
import { fakeSettings } from "./areas/settings/fake.ts";
import { fakeIssues } from "./areas/issues/fake.ts";
import { fakePulls } from "./areas/pulls/fake.ts";
import { fakeProjectArea } from "./areas/projects/fake.ts";
import { fakeSearch } from "./areas/search/fake.ts";
import { fakeSettled } from "./areas/settled/fake.ts";
import { fakeSuggest } from "./areas/suggest/fake.ts";
import { type FakeTerminals, fakeTerminals } from "./areas/terminals/fake.ts";
import {
  type FakeEntry,
  FAKE_NOW,
  fakeEntries,
  fakeHosts,
  fakeLaptop,
  fakeModels,
  fakeOlderEntries,
  fakeProjects,
  labelOf,
} from "./fake-data.ts";
import { emptyThread } from "./empty-thread.ts";
import {
  createFakeDraft,
  fakeCopies,
  type Entry,
  type FakeDraft,
  type FakeWorld,
  openFake,
  sendFake,
  stepFake,
} from "./fake-open.ts";
import { createSimulation, fail, type SimulationControls } from "./fake-simulate.ts";
import { FakeThread } from "./fake-thread.ts";
import { createSignal } from "./signal.ts";
import { webPageOf } from "./web-page.ts";
import type {
  ChildRequest,
  NewThreadDefaults,
  Host,
  Overview,
  Result,
  T3Client,
  ThreadRef,
  ThreadRow,
} from "./types.ts";
import { threadControls } from "./view.ts";

export { FAKE_NOW, fakeModels } from "./fake-data.ts";

export interface FakeControls
  extends
    SimulationControls,
    ProviderControls,
    MachineControls,
    KnownControls,
    LinkControls,
    GuestControls {
  /**
   * Every working thread gets one more word group. After the last one the turn ends, in plan mode with a plan. A message
   * that speaks of a "picture" lets the agent open one first.
   */
  readonly step: () => void;
  /** Someone else writes a file while it is open here, or removes it with null. */
  readonly changeFileBehind: FakeFiles["changeBehind"];
  readonly changeWorkflowBehind: FakeDefinitions["changeWorkflowBehind"];
  /**
   * Whether threads in a new worktree show its setup from now on, one stage per `step`. `fail` breaks its script until
   * you switch to `show` and retry.
   */
  readonly setups: (mode: "skip" | "show" | "fail") => void;
  /** The agent of this thread asks for something in the turn that runs, or in a new one. */
  readonly ask: (
    ref: ThreadRef,
    what: "secret" | "several secrets" | "feedback" | "two or three",
  ) => void;
  /** Says that Codex saved a template, and cites a file, in the forms Codex has for both. */
  readonly saveTemplate: (ref: ThreadRef) => void;
  /** An agent of the thread that works is done and left a question open, `agent-3` for one. */
  readonly leaveQuestion: (key: string) => void;
  /** Ends the turn that runs, or a new one, with an error of the provider. */
  readonly failTurn: (ref: ThreadRef) => void;
  /** T3 refuses the next thread after its message was stored here, unlike `failNext("startThread")`. */
  readonly refuseStart: (message: string) => void;
  /** T3 is started again while the thread works, and its turn does not go on. */
  readonly cutOff: (ref: ThreadRef) => void;
  /** What this client may do on a machine from now on. */
  readonly allow: (environmentId: EnvironmentId, rights: Host["rights"]) => void;
  readonly suggestPrompt: (ref: ThreadRef, text: string | null) => void;
  /** Its subagents wait for the person. A side chat of the fake that asks shows up by itself. */
  readonly childrenAsk: (ref: ThreadRef, requests: ReadonlyArray<ChildRequest>) => void;
  readonly setGoal: (ref: ThreadRef, goal: Goal | null) => void;
  readonly printInTerminal: FakeTerminals["print"];
  /** Steps on a timer until the returned function is called. */
  readonly play: (everyMs: number) => () => void;
  readonly disconnect: (environmentId: EnvironmentId) => void;
  readonly reconnect: (environmentId: EnvironmentId) => void;
  /** The machine takes this client's access away. `signInLocal` brings it back. */
  readonly revoke: (environmentId: EnvironmentId) => void;
  /** Replaces the cached overview with a live one, for `createFakeClient({ cached: true })`. */
  readonly goLive: () => void;
  /** The details of an approval are missing until `arrive` is called. */
  readonly withholdDetails: (id: RuntimeRequestId) => { readonly arrive: () => void };
}

export interface FakeClient extends T3Client {
  readonly fake: FakeControls;
}

const ok: Result = { ok: true };
const fakeDefaults = createSignal<NewThreadDefaults | null>({
  runtimeMode: "full-access",
  runtimeModeFrom: "project",
  workspace: "project",
});
const SECTIONS = ["pinned", "active", "snoozed", "settled"];
const section = (row: ThreadRow) =>
  SECTIONS.indexOf(row.shelf === "active" ? (row.pinned ? "pinned" : "active") : row.shelf);

/** `away`: the program runs on a laptop with nothing open. All the work is on homelab-dev, which only the laptop knows. */
export function createFakeClient(
  options: { readonly cached?: boolean; readonly away?: "answers" | "silent" } = {},
): FakeClient {
  const away = options.away ?? null;
  const entries = new Map<string, Entry>();
  const newDrafts = new Map<string, FakeDraft>();
  const simulation = createSimulation(
    (environmentId) =>
      hosts.find((host) => host.environmentId === environmentId)?.label ?? "This machine",
  );
  const providers = fakeProviders(simulation, FAKE_NOW);
  const between = fakeLinks(
    simulation,
    () => overview.get().hosts,
    FAKE_NOW,
    (ref, change) => {
      const entry = entries.get(`${ref.environmentId}:${ref.threadId}`);
      if (!entry) return null;
      entry.offers = change(entry.offers ?? NO_OFFERS);
      update(entry);
      return entry.offers;
    },
  );
  const guests = fakeGuests(simulation, {
    now: FAKE_NOW,
    hosts: () => overview.get().hosts,
    threads: () =>
      [...entries.values()].map(({ row, thread }) => ({ ref: row.ref, title: row.title, thread })),
    changed: ({ environmentId, threadId }) => {
      const entry = entries.get(`${environmentId}:${threadId}`);
      if (entry) update(entry);
    },
  });
  const machines = fakeMachines(simulation, () => overview.get().hosts);
  const adopt = (entry: FakeEntry): Entry => {
    const adopted: Entry = Object.assign(entry, {
      changed: new Set<() => void>(),
      draft: createFakeDraft(() => update(adopted), simulation),
      pending: [],
      streamed: 0,
      // An unread thread was last seen right after its first message.
      seenAt: entry.row.unread
        ? (entry.thread.projection.turnItems[0]?.updatedAt.epochMilliseconds ?? null)
        : entry.thread.now,
      withoutDetails: new Set<RuntimeRequestId>(),
    });
    entries.set(entry.row.key, adopted);
    return adopted;
  };

  let hosts: ReadonlyArray<Host> = options.cached
    ? fakeHosts.map((host) => ({ ...host, phase: "connecting" as const, problem: null }))
    : away !== null
      ? [fakeLaptop.host]
      : fakeHosts;
  let freshness: Overview["freshness"] = options.cached ? "cached" : "live";
  let sequence = 0;
  for (const entry of fakeEntries()) adopt(entry);
  // The usual laptop has open threads, and the one of `away` has none.
  const elsewhere = new Set(away === null ? [] : entries.keys());
  if (away !== null) for (const entry of fakeLaptop.entries()) adopt(entry);

  const rows = () => {
    const placed = arrange(
      [...entries.values()]
        .map((entry) => entry.row)
        .filter(
          ({ key, ref }) =>
            away === null ||
            (hosts.some((host) => host.environmentId === ref.environmentId) &&
              !(elsewhere.has(key) && ref.environmentId === fakeLaptop.host.environmentId)),
        )
        .toSorted((a, b) => section(a) - section(b)),
    );
    for (const row of placed) entries.get(row.key)!.row = row;
    return placed;
  };
  const overview = createSignal<Overview>({
    problem: null,
    freshness,
    hosts,
    projects: away === null ? Object.values(fakeProjects) : [fakeLaptop.project],
    threads: rows(),
  });
  const counted = (projects: Overview["projects"]) => {
    const listed = [...entries.values()].map(({ row }) => row);
    return projects.map((project) => {
      const threads = listed.filter(({ projectId }) => projectId === project.id).length;
      return threads === project.threads ? project : { ...project, threads };
    });
  };
  const publish = () =>
    overview.set({
      ...overview.get(),
      freshness,
      hosts,
      projects: counted(overview.get().projects),
      threads: rows(),
    });
  publish();

  let opens = 0;
  function update(entry: Entry, patch: Partial<ThreadRow> = {}) {
    const { running, requests } = threadControls(entry.thread.projection);
    const request = requests[0];
    const linked = entry.pullRequests?.[0];
    entry.row = {
      ...entry.row,
      updatedAt: entry.thread.now,
      usedAt: Math.max(entry.row.usedAt, entry.thread.now),
      status: request
        ? request.kind === "approval"
          ? "approval"
          : "input"
        : running
          ? "working"
          : entry.row.status === "failed"
            ? "failed"
            : "ready",
      model: entry.thread.projection.thread.modelSelection,
      modelLabel: labelOf(entry.thread.projection.thread.modelSelection),
      runningSince: running ? (entry.row.runningSince ?? entry.thread.now) : null,
      paused:
        !running &&
        entry.thread.projection.runs.some(
          ({ status, queueHeld }) => status === "queued" && queueHeld === true,
        ),
      pullRequest: linked
        ? {
            number: linked.ref.number,
            state: linked.state === "open" && linked.draft ? "draft" : linked.state,
          }
        : null,
      cutOff: !running && entry.thread.projection.runs.at(-1)?.status === "cancelled",
      planReady: !running && request === undefined ? entry.thread.planReady : false,
      hasDraft: entry.draft.get() !== "" || entry.draft.attachments.get().length > 0,
      ...patch,
    };
    for (const listener of entry.changed) listener();
    if (entry.parent) {
      const { environmentId, threadId } = entry.parent.ref;
      for (const listener of entries.get(`${environmentId}:${threadId}`)?.changed ?? []) listener();
    }
    publish();
  }

  let links: ReturnType<FakeWorld["links"]> = { linkPull: () => null, linkIssue: () => null };
  let setups: ReturnType<FakeWorld["setups"]> = "skip";
  const world: FakeWorld = {
    childRequests: (entry) => [
      ...[...entries.values()].flatMap((child): ReadonlyArray<ChildRequest> => {
        if (child.parent?.ref.threadId !== entry.row.ref.threadId) return [];
        const [request] = threadControls(child.thread.projection).requests;
        return request
          ? [
              {
                ref: child.row.ref,
                name: child.row.title,
                kind:
                  request.kind === "approval" || request.kind === "question"
                    ? request.kind
                    : "secret",
              },
            ]
          : [];
      }),
      ...(entry.childRequests ?? []),
    ],
    setups: () => setups,
    links: () => links,
    simulation,
    freshness: () => freshness,
    update,
    nextId: () => {
      sequence += 1;
      return `fake-message-${sequence}`;
    },
    fork: (entry, projection) => {
      const { ref, title } = entry.row;
      const threadId = ThreadId.make(world.nextId().replace("message", "fork"));
      const fork = { environmentId: ref.environmentId, threadId };
      const { thread } = projection;
      const copy = new FakeThread(
        threadId,
        thread.projectId,
        `${title} fork`,
        thread.modelSelection,
        FAKE_NOW,
      );
      copy.projection = {
        ...projection,
        thread: { ...copy.projection.thread, runtimeMode: thread.runtimeMode },
      };
      adopt({
        thread: copy,
        earlier: 0,
        row: {
          ...entry.row,
          ref: fork,
          key: `${fork.environmentId}:${threadId}`,
          title: `${title} fork`,
          status: "ready",
          planReady: false,
          unread: false,
          pinned: false,
          shelf: "active",
          hasDraft: false,
          forkedFrom: ref,
          updatedAt: FAKE_NOW,
          usedAt: FAKE_NOW,
          createdAt: FAKE_NOW,
          runningSince: null,
        },
      });
      publish();
      return fork;
    },
    mergeInto: ({ environmentId, threadId }) => {
      const goal = entries.get(`${environmentId}:${threadId}`);
      if (!goal) return false;
      goal.mergeWaiting = true;
      update(goal);
      return true;
    },
    implement: async (entry, text, here) => {
      const { environmentId } = entry.row.ref;
      const { projectId, modelSelection } = entry.thread.projection.thread;
      if (!here)
        return start({
          environmentId,
          projectId,
          text,
          model: modelSelection,
          workspace: { kind: "project" },
        });
      const id = world.nextId();
      const sent = await sendFake(world, entry, {
        id,
        text,
        attachments: [],
        delivery: "send",
        problem: null,
      });
      return sent.ok ? { ...sent, ref: entry.row.ref } : sent;
    },
  };
  /** One that only a list or a link knows, as an archived one here. T3 answers with an error then. */
  const openMissing = (ref: ThreadRef): ReturnType<T3Client["open"]> => {
    const [like] = entries.values();
    if (!like) throw new Error("The fake has no thread at all.");
    const { projectId, modelSelection } = like.thread.projection.thread;
    const row = { ...like.row, ref, key: `${ref.environmentId}:${ref.threadId}`, title: "" };
    const entry = adopt({
      thread: new FakeThread(ref.threadId, projectId, "", modelSelection, FAKE_NOW),
      earlier: 0,
      row,
    });
    entries.delete(row.key);
    const state = {
      ...emptyThread(ref, undefined),
      loading: false,
      problem: "This thread could not be loaded.",
    };
    return { ...openFake(world, entry), get: () => state };
  };
  const during = ({ environmentId, threadId }: ThreadRef, change: (entry: Entry) => void) => {
    const entry = entries.get(`${environmentId}:${threadId}`);
    if (!entry) throw new Error(`The fake has no thread ${threadId}.`);
    change(entry);
    update(entry);
  };
  const on = (environmentId: EnvironmentId) =>
    [...entries.values()].filter((entry) => entry.row.ref.environmentId === environmentId);
  const setHost = (environmentId: EnvironmentId, patch: Partial<Host>) => {
    hosts = hosts.map((host) =>
      host.environmentId === environmentId ? { ...host, ...patch } : host,
    );
    publish();
    for (const entry of on(environmentId)) for (const listener of entry.changed) listener();
  };
  const reconnect = (environmentId: EnvironmentId) => {
    if (hosts.find((host) => host.environmentId === environmentId)?.signIn) return;
    simulation.lost.delete(environmentId);
    setHost(environmentId, {
      phase: "connected",
      problem: null,
      signIn: false,
      retryAt: null,
      lastContact: null,
    });
    for (const entry of on(environmentId))
      for (const message of entry.pending)
        if (message.problem === null) void sendFake(world, entry, message);
  };
  const organize = (action: string, ref: ThreadRef, patch: Partial<ThreadRow>): Promise<Result> =>
    simulation.act(action, ref.environmentId, () => {
      const entry = entries.get(`${ref.environmentId}:${ref.threadId}`);
      if (!entry) return fail("This thread was deleted.");
      update(entry, patch);
      return ok;
    });
  const newDraft: FakeClient["newDraft"] = (environmentId, projectId) => {
    const key = `${environmentId}:${projectId}`;
    const draft: FakeDraft =
      newDrafts.get(key) ??
      createFakeDraft(() => {
        // The one that changed last stands last.
        newDrafts.delete(key);
        newDrafts.set(key, draft);
      }, simulation);
    newDrafts.set(key, draft);
    return draft;
  };

  const refusals: Array<string> = [];
  const start: FakeClient["startThread"] = async ({
    environmentId,
    projectId,
    text,
    model,
    workspace,
    runtimeMode,
    interactionMode,
    attachments: given,
  }) => {
    const project = overview
      .get()
      .projects.find((item) => item.environmentId === environmentId && item.id === projectId);
    if (!project) return fail("This project is not on that machine.");
    const started = await simulation.act("startThread", null, () => ok);
    if (!started.ok) return started;
    const refusal = refusals.shift() ?? null;
    const id = world.nextId();
    const threadId = ThreadId.make(id.replace("message", "thread"));
    const selection: ModelSelection = model ?? {
      instanceId: ProviderInstanceId.make("claudeAgent"),
      model: "claude-opus-5-5",
    };
    const title = text.trim().split("\n")[0]!.slice(0, 60);
    const ref = { environmentId, threadId };
    const entry = adopt({
      thread: new FakeThread(threadId, projectId, title, selection, FAKE_NOW).configure({
        ...(runtimeMode ? { runtimeMode } : {}),
        ...(interactionMode ? { interactionMode } : {}),
      }),
      earlier: 0,
      row: {
        ref,
        key: `${environmentId}:${threadId}`,
        title,
        projectId,
        projectTitle: project.title,
        model: selection,
        modelLabel: labelOf(selection),
        hostLabel: hosts.find((host) => host.environmentId === environmentId)?.label ?? "",
        status: "working",
        planReady: false,
        unread: false,
        woke: false,
        pinned: false,
        shelf: "active",
        snoozedUntil: null,
        terminalRunning: false,
        paused: false,
        cutOff: false,
        createdAt: FAKE_NOW,
        pullRequest: null,
        unsent: false,
        ...PLAIN,
        hasDraft: false,
        branch:
          workspace.kind === "worktree"
            ? "t3/new-work"
            : workspace.kind === "existing"
              ? workspace.branch
              : null,
        worktree:
          workspace.kind === "worktree"
            ? "/home/mathis/.t3/worktrees/scoreboard/new-work"
            : workspace.kind === "existing"
              ? workspace.path
              : null,
        forkedFrom: null,
        updatedAt: FAKE_NOW,
        usedAt: FAKE_NOW,
        runningSince: FAKE_NOW,
      },
    });
    if (workspace.kind === "worktree" && setups !== "skip") entry.setup = startFakeSetup(FAKE_NOW);
    const draft = newDrafts.get(`${environmentId}:${projectId}`);
    const attachments = given ?? (draft?.get() === text ? draft.attachments.get() : []);
    if (draft?.get() === text) draft.clear();
    if (refusal !== null) {
      entry.pending = [{ id, text, attachments, delivery: "send", problem: refusal }];
      update(entry, { status: "failed", unsent: true, runningSince: null });
      return { ...fail(refusal), listed: ref };
    }
    const sent = await sendFake(world, entry, {
      id,
      text,
      attachments,
      delivery: "send",
      problem: null,
    });
    return sent.ok ? { ...sent, ref } : sent;
  };
  const beforeSettled = new Map<string, ThreadRow>();
  const held = fakeOlderEntries(away === null ? undefined : fakeLaptop.project);
  const known = fakeKnown(simulation, away, {
    hosts: () => overview.get().hosts,
    arrive: (name) => {
      const host = fakeHosts.find(({ label }) => label === name);
      if (!host) return EnvironmentId.make(`fake-${name}`);
      hosts = [...hosts, { ...host, local: false }];
      overview.set({
        ...overview.get(),
        projects: [...Object.values(fakeProjects), ...overview.get().projects],
      });
      publish();
      return host.environmentId;
    },
  });
  const {
    print: printInTerminal,
    endAll: endTerminalsOf,
    ...terminalArea
  } = fakeTerminals(
    simulation,
    [...entries.values()].find((entry) => entry.row.title.startsWith("Golden score"))!.row.ref,
    FAKE_NOW,
  );
  const golden = [...entries.values()].find((entry) => entry.row.title.startsWith("Golden score"))!
    .row.ref;
  const { linked: linkPull, ...pullArea } = fakePulls(
    simulation,
    fakeProjects.scoreboard,
    FAKE_NOW,
    golden,
  );
  const { linked: linkIssue, ...issueArea } = fakeIssues(
    simulation,
    fakeProjects.scoreboard,
    FAKE_NOW,
    golden,
  );
  links = { linkPull, linkIssue };
  const { changeBehind, ...fileArea } = fakeFiles(simulation);
  const definitions = fakeWorkflowDefinitions(simulation);

  const { leaveQuestion, ...agentArea } = fakeAgents(
    simulation,
    [...entries.values()].find((entry) => entry.row.status === "working")!.row.ref,
    FAKE_NOW,
    [...entries.values()].slice(-4).map((entry) => entry.row.ref),
    (ref) => {
      const source = entries.get(`${ref.environmentId}:${ref.threadId}`);
      if (!source) return null;
      const { projectId, modelSelection } = source.thread.projection.thread;
      const threadId = ThreadId.make(world.nextId().replace("message", "side-chat"));
      const side = { environmentId: ref.environmentId, threadId };
      adopt({
        thread: new FakeThread(threadId, projectId, "Side chat", modelSelection, FAKE_NOW),
        earlier: 0,
        row: {
          ...source.row,
          ref: side,
          key: `${side.environmentId}:${threadId}`,
          title: "Side chat",
          status: "ready",
          unread: false,
          pinned: false,
          hasDraft: false,
          runningSince: null,
        },
      }).parent = { ref, title: source.row.title, kind: "side chat", readOnly: false };
      return side;
    },
  );
  return {
    ...fakeSettled(simulation, held, (loaded) => {
      for (const entry of loaded) adopt(entry);
      publish();
    }),
    ...fakeSearch(simulation, () => [...entries.values(), ...held]),
    ...fakeSuggest(simulation),
    ...fileArea,
    ...fakeGit(simulation),
    ...terminalArea,
    ...pullArea,
    ...fakeStash(simulation, FAKE_NOW),
    ...fakeLines(() => createFakeDraft(() => {}, simulation)),
    ...fakeAttachments(simulation),
    ...issueArea,
    ...agentArea,
    ...fakeDiffs(simulation, (ref) => entries.get(`${ref.environmentId}:${ref.threadId}`)),
    ...fakeWorktrees(simulation, {
      threads: () => overview.get().threads,
      working: ({ environmentId, threadId }) =>
        entries.get(`${environmentId}:${threadId}`)?.thread.run !== undefined,
      move: ({ environmentId, threadId }, to) => {
        const entry = entries.get(`${environmentId}:${threadId}`);
        if (entry) update(entry, to);
        return entry !== undefined;
      },
    }),
    ...fakeRepositories(
      simulation,
      (threadId) =>
        [...entries.values()].find(({ row }) => row.ref.threadId === threadId)?.row.projectId ??
        null,
    ),
    ...fakeSettings(simulation),
    ...fakeScripts(simulation),
    ...fakeTools(simulation),
    ...fakeSecrets(simulation),
    ...fakeAgentSettings(simulation, providers.roster),
    ...fakeServices(simulation),
    ...fakePrices(simulation),
    ...fakeForges(simulation),
    ...fakeVoice(
      simulation,
      (id) => hosts.find((host) => host.environmentId === id)?.label ?? "this machine",
    ),
    ...fakeAcp(simulation, providers.roster, FAKE_NOW, () => golden.threadId),
    ...fakeTrackers(simulation, fakeProjects.scoreboard.id),
    ...fakeEarlier(simulation, FAKE_NOW),
    ...fakeGuides(simulation, FAKE_NOW),
    ...providers.area,
    ...machines.area,
    ...known.area,
    ...between.area,
    ...guests.area,
    ...fakeAccess(simulation, FAKE_NOW, (environmentId, label) => {
      if (label !== "") setHost(environmentId, { label });
    }),
    ...fakeForwards(simulation, () => overview.get().hosts),
    ...fakeDiagnostics(simulation, FAKE_NOW),
    ...fakeStorage(simulation, FAKE_NOW, () => overview.get().hosts),
    ...fakePreviews(simulation),
    ...fakeLinked((through) => {
      const some = on(through)[0];
      return some ? openFake(world, some) : null;
    }),
    ...fakePlacement(
      simulation,
      () => overview.get().hosts,
      () => overview.get().projects,
    ),
    ...fakeDevices(
      simulation,
      () => overview.get().hosts,
      (environmentId) => on(environmentId)[0]?.row.ref ?? null,
    ),
    attend: async () => {},
    watched: async () => {},
    draftsOf: (environmentId) => {
      const titles = [...entries.values()]
        .filter(({ row }) => row.ref.environmentId === environmentId && row.hasDraft)
        .map(({ row }) => row.title);
      return { count: titles.length, titles };
    },
    webPage: (environmentId, path) => webPageOf(overview.get(), environmentId, path),
    ...fakeSchedule(simulation, {
      now: FAKE_NOW,
      projects: () => overview.get().projects,
      model: fakeModels[0]!.selection,
      labelOf,
      start: (environmentId, projectId, text) =>
        start({ environmentId, projectId, text, model: null, workspace: { kind: "project" } }),
    }),
    ...definitions.area,
    ...fakeWorkflows(
      simulation,
      FAKE_NOW,
      (environmentId) => on(environmentId)[0]?.row.ref ?? null,
    ),
    ...fakeManage(simulation, {
      now: FAKE_NOW,
      row: ({ environmentId, threadId }) => entries.get(`${environmentId}:${threadId}`)?.row,
      rows,
      change: ({ environmentId, threadId }, patch) => {
        const entry = entries.get(`${environmentId}:${threadId}`);
        if (entry) update(entry, patch);
      },
      order: (keys) => {
        for (const key of keys) {
          const entry = entries.get(key)!;
          entries.delete(key);
          entries.set(key, entry);
        }
        publish();
      },
      remove: ({ environmentId, threadId }) => {
        endTerminalsOf({ environmentId, threadId });
        const key = `${environmentId}:${threadId}`;
        const entry = entries.get(key)!;
        entries.delete(key);
        publish();
        return () => {
          entries.set(key, entry);
          publish();
        };
      },
    }),
    ...fakePrompts(simulation, () => overview.get().projects),
    ...fakeYear(
      () =>
        overview.get().threads.find(({ title }) => title.startsWith("Golden"))?.ref.threadId ?? "",
    ),
    ...fakeUsage(simulation, () => overview.get().hosts, FAKE_NOW),
    ...fakeClones(simulation, (environmentId, path) => {
      const id = ProjectId.make(`fake-clone-${overview.get().projects.length + 1}`);
      const { scoreboard } = fakeProjects;
      const title = path.split("/").at(-1)!;
      overview.set({
        ...overview.get(),
        projects: [
          ...overview.get().projects,
          { ...scoreboard, environmentId, id, title, path, pinned: false, threads: 0 },
        ],
      });
      return id;
    }),
    ...fakeProjectArea(simulation, {
      projects: () => overview.get().projects,
      set: (projects) => {
        overview.set({ ...overview.get(), projects });
        publish();
      },
      dropThreads: (id) => {
        for (const [key, entry] of entries) if (entry.row.projectId === id) entries.delete(key);
      },
      threadOf: ({ environmentId, threadId }) => {
        const entry = entries.get(`${environmentId}:${threadId}`);
        return entry
          ? {
              projectId: entry.row.projectId,
              move: (to) => {
                entry.thread.configure({ projectId: to.id });
                update(entry, { projectId: to.id, projectTitle: to.title });
              },
            }
          : null;
      },
    }),
    overview,
    newDraft,
    newDrafts: () =>
      [...newDrafts].toReversed().flatMap(([key, draft]) => {
        const [environmentId, ...project] = key.split(":");
        const files = draft.attachments.get().length;
        return draft.get() === "" && files === 0
          ? []
          : [
              {
                environmentId: EnvironmentId.make(environmentId!),
                projectId: project.join(":") as ProjectId,
                text: draft.get(),
                files,
                isElsewhere: false,
              },
            ];
      }),
    copyFiles: fakeCopies,
    open: (ref) => {
      const key = `${ref.environmentId}:${ref.threadId}`;
      const older = held.findIndex((entry) => entry.row.ref.threadId === ref.threadId);
      // A search finds threads the overview does not list yet, and those open like any other.
      if (older >= 0) for (const entry of held.splice(older, 1)) adopt(entry);
      const entry = entries.get(key);
      if (!entry) return openMissing(ref);
      opens += 1;
      entry.row = { ...entry.row, usedAt: FAKE_NOW + opens };
      // Whoever opens it may do so because the overview changed.
      queueMicrotask(publish);
      return openFake(world, entry);
    },
    startThread: start,
    takeBackStarts: (refs, into) => {
      const found = refs.flatMap((ref) => {
        const entry = entries.get(`${ref.environmentId}:${ref.threadId}`);
        return entry?.row.unsent === true && entry.row.status === "failed" ? [entry] : [];
      });
      const box = into && newDraft(into.environmentId, into.projectId);
      const [first] = found;
      const isTaken =
        first !== undefined && box?.get() === "" && box.attachments.get().length === 0;
      if (isTaken && into) {
        const [message] = first.pending;
        newDrafts
          .get(`${into.environmentId}:${into.projectId}`)!
          .put(message!.text, message!.attachments);
      }
      for (const entry of isTaken ? found : found.slice(1)) entries.delete(entry.row.key);
      publish();
      return isTaken;
    },
    settle: async (ref, settled) => {
      const key = `${ref.environmentId}:${ref.threadId}`;
      const row = entries.get(key)?.row;
      const result = await organize("settle", ref, {
        shelf: settled ? "settled" : "active",
        ...(settled ? { pinned: false, snoozedUntil: null } : {}),
      });
      if (result.ok && settled && row) beforeSettled.set(key, row);
      return result;
    },
    undoSettle: async (ref) => {
      const row = beforeSettled.get(`${ref.environmentId}:${ref.threadId}`);
      if (!row) return fail("There is nothing to undo for this thread.");
      const { shelf, pinned, snoozedUntil } = row;
      const result = await organize("undoSettle", ref, { shelf, pinned, snoozedUntil });
      if (result.ok) beforeSettled.delete(row.key);
      return result;
    },
    snooze: (ref, time) =>
      organize("snooze", ref, {
        shelf: time === null ? "active" : "snoozed",
        snoozedUntil: time,
      }),
    snoozeChoices: async () => [
      { label: "In 1 hour", when: "22:00", until: FAKE_NOW + 3_600_000 },
      { label: "In 3 hours", when: "00:00", until: FAKE_NOW + 3 * 3_600_000 },
      { label: "Tomorrow", when: "09:00", until: FAKE_NOW + 12 * 3_600_000 },
      { label: "Indefinitely", when: "", until: Date.parse("9999-12-31T23:59:59.000Z") },
    ],
    markRead: (ref) => organize("markRead", ref, { unread: false, woke: false }),
    markUnread: (ref) => organize("markUnread", ref, { unread: true }),
    rename: (ref, title) => organize("rename", ref, { title }),
    newThreadDefaults: () => fakeDefaults,
    modelsFor: () => createSignal(fakeModels),
    connectLocal: () => simulation.act("connectLocal", null, () => ok),
    signInLocal: () =>
      simulation.act("signInLocal", null, () => {
        const refused = hosts.find((host) => host.signIn);
        if (refused) {
          setHost(refused.environmentId, { signIn: false });
          reconnect(refused.environmentId);
        }
        return ok;
      }),
    pair: (url) =>
      simulation.act("pair", null, () =>
        URL.canParse(url) ? ok : fail("This is not a pairing link. Run `t3 pair` for a new one."),
      ),
    retry: reconnect,
    forget: (environmentId) =>
      simulation.act("forget", null, () => {
        const reached = !simulation.lost.has(environmentId);
        for (const entry of on(environmentId)) entries.delete(entry.row.key);
        hosts = hosts.filter((host) => host.environmentId !== environmentId);
        overview.set({
          ...overview.get(),
          hosts,
          projects: overview.get().projects.filter((item) => item.environmentId !== environmentId),
          threads: rows(),
        });
        return {
          ok: true as const,
          note: reached ? null : "That machine was not reached. Remove this client there too.",
        };
      }),
    close: () => Promise.resolve(),
    fake: {
      ...simulation.controls,
      refuseStart: (message) => void refusals.push(message),
      ...providers.controls,
      ...machines.controls,
      ...known.controls,
      ...between.controls,
      ...guests.controls,
      changeFileBehind: changeBehind,
      changeWorkflowBehind: definitions.changeWorkflowBehind,
      printInTerminal,
      ask: (ref, what) =>
        during(ref, (entry) => {
          if (!entry.thread.run) entry.thread.ask("Go on.");
          if (what === "feedback") entry.thread.requestFeedback();
          else if (what === "two or three")
            entry.thread.requestAnswer([
              {
                id: "days",
                header: "Days",
                question: "On which days does the club train?",
                multiSelect: true,
                minSelections: 2,
                maxSelections: 3,
                required: true,
                options: ["Monday", "Tuesday", "Thursday", "Friday"].map((label) => ({
                  label,
                  description: "",
                })),
              },
            ]);
          else entry.thread.requestSecret(what === "several secrets");
        }),
      leaveQuestion,
      saveTemplate: (ref) =>
        during(ref, (entry) => {
          if (!entry.thread.run) entry.thread.ask("Keep this letter as a template.");
          entry.thread.say(
            'It is kept, with the head from :codex-file-citation{path="src/head.md" line_range_start="3" line_range_end="8"}.\n\n::artifact-template{skill_name="artifact-template-club-letter" skill_directory="/home/mathis/.codex/skills/club-letter" display_name="Club letter" artifact_kind="document"}',
          );
          entry.thread.finish("completed");
        }),
      failTurn: (ref) =>
        during(ref, (entry) => {
          if (!entry.thread.run) entry.thread.ask("Look at the backup.");
          entry.thread.fail("The connection to the model was lost.");
        }),
      cutOff: (ref) =>
        during(ref, (entry) => {
          if (!entry.thread.run) entry.thread.ask("Look at the backup.");
          entry.thread.finish("cancelled");
        }),
      allow: (environmentId, rights) => setHost(environmentId, { rights }),
      suggestPrompt: (ref, text) =>
        during(ref, (entry) => {
          entry.suggestedPrompt = text;
        }),
      childrenAsk: (ref, requests) =>
        during(ref, (entry) => {
          entry.childRequests = requests;
        }),
      setGoal: (ref, goal) =>
        during(ref, (entry) => {
          entry.goal = goal;
        }),
      setups: (mode) => {
        setups = mode;
      },
      step: () => {
        for (const entry of entries.values()) stepFake(world, entry);
      },
      play: (everyMs) => {
        const timer = setInterval(() => {
          for (const entry of entries.values()) stepFake(world, entry);
        }, everyMs);
        return () => clearInterval(timer);
      },
      disconnect: (environmentId) => {
        simulation.lost.add(environmentId);
        setHost(environmentId, {
          phase: "reconnecting",
          retryAt: FAKE_NOW + 5_000,
          lastContact: FAKE_NOW,
          problem: "The connection dropped. T3 is trying again.",
        });
      },
      reconnect,
      revoke: (environmentId) => {
        simulation.lost.add(environmentId);
        setHost(environmentId, {
          phase: "blocked",
          signIn: true,
          problem: "This machine no longer accepts this client. Sign in again or remove it.",
        });
      },
      goLive: () => {
        freshness = "live";
        hosts = fakeHosts;
        publish();
        for (const entry of entries.values()) for (const listener of entry.changed) listener();
      },
      withholdDetails: (id) => {
        const holders = [...entries.values()].filter((entry) =>
          entry.thread.projection.runtimeRequests.some((request) => request.id === id),
        );
        for (const entry of holders) entry.withoutDetails.add(id);
        for (const entry of holders) update(entry);
        return {
          arrive: () => {
            for (const entry of holders) entry.withoutDetails.delete(id);
            for (const entry of holders) update(entry);
          },
        };
      },
    },
  };
}
