/** The connected part of the client. It runs in the worker, because Effect and client-runtime are heavy. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createAttachments } from "./areas/attachments/live.ts";
import { createAgents } from "./areas/agents/live.ts";
import { createKnown } from "./areas/known/live.ts";
import { createMachineList } from "./areas/machines/live.ts";
import { createSshQuestions } from "./areas/machines/ssh.ts";
import { createManage } from "./areas/manage/live.ts";
import { createSecrets } from "./areas/secrets/live.ts";
import { createPlacement } from "./areas/placement/live.ts";
import { createForwards } from "./areas/forwards/live.ts";
import { createSettings } from "./areas/settings/live.ts";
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
import { createPace } from "./pace.ts";
import { createPicks } from "./picks.ts";
import { openThread, type ThreadServices } from "./thread.ts";
import { createTriage } from "./triage.ts";
import { createUploads } from "./uploads.ts";
import { eventually, openStore, PATIENCE_MS } from "./store.ts";
import type { ModelChoice } from "./types.ts";
import type { LateParts } from "./late.ts";
import type { FromWorker, LiveClient, LiveThread, WorkerInput } from "./worker/protocol.ts";

/** What the list, an open thread, a new one and Ctrl+K need. */
export type EarlyClient = Omit<LiveClient, keyof LateParts>;
export interface Started {
  readonly client: EarlyClient;
  /** The pages that somebody has to open first. Their code is not even read before. */
  readonly whole: () => Promise<LiveClient>;
}

export function startLive(
  { folders, t3Home: home, overview: shown }: WorkerInput,
  post: (message: FromWorker) => void,
): Started {
  const store = openStore(folders.state, thisClient, PATIENCE_MS);
  const drafts = storedDrafts(store);
  const outbox = createOutbox(store);
  const picks = createPicks(store);
  const files = createAttachmentFiles(folders.state);
  const overview = createSignal(shown);
  const sshQuestions = createSshQuestions();
  const attention = createAttention();
  const pace = createPace();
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
    pace,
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
  const { connectSsh, ...known } = createKnown(services, folders.state, (id) =>
    overview.get().hosts.some(({ environmentId, local }) => environmentId === id && local),
  );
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

  const client: EarlyClient = {
    overview,
    attend: async (active) => attention.set(active),
    watched: async (isWatched) => pace.set(isWatched),
    attach: files.add,
    uploads: uploads.states,
    wantUploads: uploads.want,
    retryUpload: uploads.retry,
    ...createAttachments(services, files),
    ...triage,
    ...createManage(services, undoStep),
    ...search,
    ...createSuggest(services),
    ...projects,
    ...createSettings(services),
    ...createSecrets(services),
    forwards: forwards.forwards,
    ...placement,
    ...createMachineList(services, sshQuestions, connectSsh),
    ...known,
    ...createAgents(services),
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
  return {
    client,
    whole: async () => {
      const { createLate } = await import("./late.ts");
      return {
        ...client,
        ...createLate(services, { overview, addProject: projects.addProject }),
      };
    },
  };
}
