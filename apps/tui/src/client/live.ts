/** The connected part of the client. It runs in the worker, because Effect and client-runtime are heavy. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createAttachments } from "./areas/attachments/live.ts";
import { createAgents } from "./areas/agents/live.ts";
import { createClones } from "./areas/clone/live.ts";
import { createWorktrees } from "./areas/worktrees/live.ts";
import { createRepositories } from "./areas/repositories/live.ts";
import { createProviders } from "./areas/providers/live.ts";
import { createYear } from "./areas/year/live.ts";
import { createUsage } from "./areas/usage/live.ts";
import { createKnown } from "./areas/known/live.ts";
import { createMachineList } from "./areas/machines/live.ts";
import { createSshQuestions } from "./areas/machines/ssh.ts";
import { createLinks } from "./areas/links/live.ts";
import { createManage } from "./areas/manage/live.ts";
import { createAccess } from "./areas/access/live.ts";
import { createDevices } from "./areas/devices/live.ts";
import { createGuides } from "./areas/guide/live.ts";
import { createScripts } from "./areas/scripts/live.ts";
import { createTools } from "./areas/tools/live.ts";
import { createSecrets } from "./areas/secrets/live.ts";
import { createAgentSettings } from "./areas/agent-settings/live.ts";
import { createAcp } from "./areas/acp/live.ts";
import { createVoice } from "./areas/voice/live.ts";
import { createForges } from "./areas/forges/live.ts";
import { createTrackers } from "./areas/trackers/live.ts";
import { createPrices } from "./areas/prices/live.ts";
import { createServices } from "./areas/services/live.ts";
import { createEarlier } from "./areas/earlier/live.ts";
import { createDiagnostics } from "./areas/diagnostics/live.ts";
import { createGuests } from "./areas/guests/live.ts";
import { createPrompts } from "./areas/prompts/live.ts";
import { createLinked } from "./areas/linked/live.ts";
import { createPlacement } from "./areas/placement/live.ts";
import { createPreviews } from "./areas/previews/live.ts";
import { createStorage } from "./areas/storage/live.ts";
import { createForwards } from "./areas/forwards/live.ts";
import { createSchedule } from "./areas/schedule/live.ts";
import { createWorkflowDefinitions } from "./areas/workflows/definitions.ts";
import { createWorkflows } from "./areas/workflows/live.ts";
import { createSettings } from "./areas/settings/live.ts";
import { createDiffs } from "./areas/diffs/live.ts";
import { createFiles } from "./areas/files/live.ts";
import { createGit } from "./areas/git/live.ts";
import { createIssues } from "./areas/issues/live.ts";
import { createPullRequests } from "./areas/pulls/live.ts";
import { createProjects } from "./areas/projects/live.ts";
import { createSearch } from "./areas/search/live.ts";
import { createSettled } from "./areas/settled/live.ts";
import { createTerminals } from "./areas/terminals/live.ts";
import { storedStash } from "./areas/stash/store.ts";
import { createSuggest } from "./areas/suggest/live.ts";
import { createAtoms } from "./atoms.ts";
import { createAttention } from "./attention.ts";
import { cacheOf } from "./cache.ts";
import { storedDrafts } from "./drafts.ts";
import { nameThreads } from "./errors.ts";
import { removeFile, thisClient } from "./files.ts";
import { createAttachmentFiles, dropStrayFiles } from "./attachments.ts";
import { createMachines } from "./machines.ts";
import { defaultModel, modelChoices } from "./models.ts";
import { environmentIdOf, t3Home } from "./local.ts";
import { createOutbox } from "./outbox.ts";
import { createOverviewAtom } from "./rows.ts";
import { createSender } from "./send.ts";
import { watchNewThreadDefaults } from "./new-thread-defaults.ts";
import { createSignal, keepRows } from "./signal.ts";
import { startThread } from "./start.ts";
import { createPicks } from "./picks.ts";
import { openThread, type ThreadServices } from "./thread.ts";
import { createTriage } from "./triage.ts";
import { createUploads } from "./uploads.ts";
import { eventually, openStore, PATIENCE_MS } from "./store.ts";
import type { ModelChoice } from "./types.ts";
import type { FromWorker, LiveClient, LiveThread, WorkerInput } from "./worker/protocol.ts";

export function startLive(
  { folders, t3Home: home, overview: shown }: WorkerInput,
  post: (message: FromWorker) => void,
): LiveClient {
  const store = openStore(folders.state, thisClient, PATIENCE_MS);
  const drafts = storedDrafts(store);
  const outbox = createOutbox(store);
  const picks = createPicks(store);
  const files = createAttachmentFiles(folders.state);
  const overview = createSignal(shown);
  const sshQuestions = createSshQuestions();
  const attention = createAttention();
  const atoms = createAtoms(folders, sshQuestions, attention);
  const registry = AtomRegistry.make();
  const stops: Array<() => void> = [];

  const clockAtom = Atom.make(0).pipe(Atom.keepAlive);
  let wake: { readonly at: string; readonly timer: ReturnType<typeof setTimeout> } | null = null;
  const onNextWake = (at: string | null) => {
    if (at === (wake?.at ?? null)) return;
    if (wake !== null) clearTimeout(wake.timer);
    wake = null;
    if (at === null) return;
    const wait = Math.min(2 ** 31 - 1, Math.max(0, Date.parse(at) - Date.now()) + 50);
    const timer = setTimeout(() => {
      wake = null;
      registry.update(clockAtom, (tick) => tick + 1);
    }, wait);
    timer.unref?.();
    wake = { at, timer };
  };
  const unsentAtom = Atom.make(outbox.get()).pipe(Atom.keepAlive);
  stops.push(outbox.subscribe(() => registry.set(unsentAtom, outbox.get())));
  const settled = createSettled(atoms, registry);
  const { overviewAtom, searchable } = createOverviewAtom({
    atoms,
    listedAtom: settled.listedAtom,
    clockAtom,
    unsentAtom,
    onNextWake,
    initial: overview.get(),
    localId: () => environmentIdOf(t3Home(home)),
  });
  stops.push(registry.subscribe(overviewAtom, overview.set, { immediate: true }));

  const hostLabel = (environmentId: EnvironmentId) =>
    overview.get().hosts.find((host) => host.environmentId === environmentId)?.label ??
    "This machine";
  const uploads = createUploads({
    atoms,
    registry,
    files,
    sending: () =>
      new Set(outbox.get().flatMap(({ attachments }) => attachments.map(({ id }) => id))),
  });
  const sender = createSender({
    atoms,
    registry,
    outbox,
    drafts,
    onStored: (id, draft) => post({ type: "stored", id, draft }),
    attachments: uploads,
    hostLabel,
  });

  const projectOf = (environmentId: EnvironmentId, projectId: ProjectId | null) =>
    projectId === null
      ? null
      : registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  const configOf = (environmentId: EnvironmentId): ServerConfig | null =>
    registry.get(atoms.server.configValueAtom(environmentId));
  const watchModels = (
    environmentId: EnvironmentId,
    projectId: () => ProjectId | null,
    current: () => ModelSelection | null,
  ) => {
    const choices = createSignal<ReadonlyArray<ModelChoice>>([]);
    const refresh = () => {
      const config = configOf(environmentId);
      if (config === null) return;
      const id = projectId();
      const project = projectOf(environmentId, id) ?? undefined;
      choices.set(
        keepRows(
          choices.get(),
          modelChoices({
            config,
            projectId: id,
            current: current(),
            fallback: defaultModel(config, id, project, Date.now()),
          }),
          (choice) => `${choice.selection.instanceId}:${choice.selection.model}`,
        ),
      );
    };
    const stop = registry.subscribe(atoms.server.configValueAtom(environmentId), refresh, {
      immediate: true,
    });
    return { get: choices.get, subscribe: choices.subscribe, refresh, close: stop };
  };

  const services: ThreadServices = {
    atoms,
    registry,
    outbox,
    picks,
    sender,
    uploads,
    keepFile: files.add,
    discardDraft: (key, text) => {
      drafts.consume(key, text);
      post({ type: "stored", id: "", draft: { key, text } });
    },
    hostLabel,
    models: (ref, projectId, current) => watchModels(ref.environmentId, projectId, current),
  };
  nameThreads(
    (threadId) =>
      registry.get(atoms.threadShells.threadShellsAtom).find(({ id }) => id === threadId)?.title ??
      null,
  );
  const opened = new Set<LiveThread>();
  const newThreads = new Map<string, ReturnType<typeof watchNewThreadDefaults>>();
  const newThreadModels = new Map<string, ReturnType<typeof watchModels>>();

  const terminals = createTerminals(services);
  const projects = createProjects(services);
  const { connectSsh, ...known } = createKnown(services, folders.state);
  const machines = createMachines({ atoms, registry, home: t3Home(home), overview, hostLabel });

  // A crash between copying a file and saving its draft leaves the copy behind.
  dropStrayFiles(
    folders.state,
    new Set([
      ...drafts.files(),
      ...storedStash(store)
        .get()
        .flatMap(({ attachments }) => attachments.map(({ id }) => id)),
      ...outbox.get().flatMap((entry) => entry.attachments.map((file) => file.id)),
    ]),
    Date.now(),
  );

  const { undoStep, visit, ...triage } = createTriage(services);
  const search = createSearch({ atoms, registry, overview, searchable, visit });
  const { closePlacement, ...placement } = createPlacement(services, folders.config);
  const forwards = createForwards(
    services,
    (environmentId) =>
      overview.get().hosts.find((host) => host.environmentId === environmentId)?.local === true,
  );

  return {
    overview,
    attend: async (active) => attention.set(active),
    attach: files.add,
    uploads: uploads.states,
    wantUploads: uploads.want,
    retryUpload: uploads.retry,
    ...createAttachments(services, files),
    ...triage,
    ...createManage(services, undoStep),
    ...search,
    ...createSuggest(services),
    ...createDiffs(services),
    ...projects,
    ...createClones(services),
    ...createSettings(services),
    ...createScripts(services),
    ...createTools(services),
    ...createSecrets(services),
    ...createAgentSettings(services),
    ...createServices(services),
    ...createPrices(services),
    ...createForges(services),
    ...createVoice(services),
    ...createAcp(services),
    ...createTrackers(services),
    ...createEarlier(services, projects.addProject),
    ...createSchedule(services),
    ...createAccess(services),
    forwards: forwards.forwards,
    ...createDiagnostics(services),
    ...createStorage(services),
    ...createPreviews(services),
    ...placement,
    ...createLinked(services),
    ...createPrompts(services),
    ...createGuests(services),
    ...createDevices(services),
    ...createWorkflows(services),
    ...createWorkflowDefinitions(services),
    ...createLinks(services),
    ...createMachineList(services, sshQuestions, connectSsh),
    ...known,
    ...createProviders(services),
    ...createYear(services),
    ...createUsage(services, () => overview.get().hosts.map(({ environmentId }) => environmentId)),
    ...createRepositories(services),
    ...createWorktrees(services),
    ...createFiles(services),
    ...createGit(services),
    ...createAgents(services),
    ...createPullRequests(services),
    ...createGuides(services),
    ...createIssues(services),
    terminals: terminals.terminals,
    terminal: terminals.terminal,
    projectActions: terminals.projectActions,
    older: settled.older,
    loadOlder: settled.loadOlder,
    endTerminal: terminals.endTerminal,
    open: (ref) => {
      const handle = openThread(services, ref);
      opened.add(handle);
      return {
        ...handle,
        close: () => {
          opened.delete(handle);
          handle.close();
        },
      };
    },
    newThreadDefaults: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      let defaults = newThreads.get(key);
      if (!defaults) {
        defaults = watchNewThreadDefaults(services, environmentId, projectId);
        newThreads.set(key, defaults);
      }
      return defaults;
    },
    modelsFor: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      let models = newThreadModels.get(key);
      if (!models) {
        models = watchModels(
          environmentId,
          () => projectId,
          () => null,
        );
        newThreadModels.set(key, models);
      }
      return models;
    },
    startThread: (request) => startThread(services, request),
    connectLocal: machines.connectLocal,
    signInLocal: machines.signInLocal,
    pair: machines.pair,
    retry: machines.retry,
    forget: async (environmentId) => {
      const forgotten = await machines.forget(environmentId);
      if (!forgotten.ok) return forgotten;
      for (const entry of outbox.get())
        if (entry.environmentId === environmentId) files.drop(entry.attachments);
      eventually(() => outbox.forget(environmentId));
      eventually(() => picks.forget(environmentId));
      removeFile(cacheOf(folders.cache, environmentId));
      return forgotten;
    },
    close: async () => {
      for (const handle of opened) handle.close();
      machines.close();
      forwards.closeForwards();
      closePlacement();
      settled.close();
      terminals.closeList();
      if (wake !== null) clearTimeout(wake.timer);
      sender.close();
      uploads.close();
      for (const models of newThreadModels.values()) models.close();
      for (const defaults of newThreads.values()) defaults.close();
      for (const stop of stops) stop();
      registry.dispose();
      store.close();
    },
  };
}
