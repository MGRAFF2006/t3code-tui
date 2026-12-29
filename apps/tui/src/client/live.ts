/** The connected part of the client. Loaded after the first screen because Effect and client-runtime are heavy. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createDiffs } from "./areas/diffs/live.ts";
import { createProjects } from "./areas/projects/live.ts";
import { createSearch } from "./areas/search/live.ts";
import { createSettled } from "./areas/settled/live.ts";
import { createSuggest } from "./areas/suggest/live.ts";
import { createAtoms } from "./atoms.ts";
import { cacheOf } from "./cache.ts";
import type { Drafts } from "./drafts.ts";
import { type ClientFolders, removeFile } from "./files.ts";
import { type AttachmentFiles, dropStrayFiles } from "./attachments.ts";
import { createMachines } from "./machines.ts";
import { defaultModel, modelChoices } from "./models.ts";
import type { Outbox } from "./outbox.ts";
import { createOverviewAtom } from "./rows.ts";
import { createSender } from "./send.ts";
import { createSignal, keepRows, type Source } from "./signal.ts";
import { startThread } from "./start.ts";
import { openThread, type ThreadServices } from "./thread.ts";
import { createTriage } from "./triage.ts";
import { createUploads } from "./uploads.ts";
import type { ModelChoice, Overview, T3Client, ThreadHandle } from "./types.ts";

export interface LiveInput {
  readonly folders: ClientFolders;
  readonly home: string;
  readonly overview: Source<Overview>;
  readonly drafts: Drafts;
  readonly outbox: Outbox;
  readonly files: AttachmentFiles;
}

export type LiveClient = Omit<T3Client, "overview" | "newDraft">;

export function startLive(input: LiveInput): LiveClient {
  const { folders, home, overview, drafts, outbox, files } = input;
  const atoms = createAtoms(folders);
  const registry = AtomRegistry.make();
  const stops: Array<() => void> = [];

  const clockAtom = Atom.make(0).pipe(Atom.keepAlive);
  const draftsAtom = Atom.make(drafts.keys.get()).pipe(Atom.keepAlive);
  stops.push(drafts.keys.subscribe(() => registry.set(draftsAtom, drafts.keys.get())));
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
  const settled = createSettled(atoms, registry);
  const { overviewAtom, searchable } = createOverviewAtom({
    atoms,
    listedAtom: settled.listedAtom,
    clockAtom,
    draftsAtom,
    onNextWake,
    initial: overview.get(),
  });
  stops.push(registry.subscribe(overviewAtom, overview.set, { immediate: true }));

  const hostLabel = (environmentId: EnvironmentId) =>
    overview.get().hosts.find((host) => host.environmentId === environmentId)?.label ??
    "This machine";
  const sender = createSender({
    atoms,
    registry,
    outbox,
    drafts,
    attachments: createUploads(atoms, registry, files),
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
    drafts,
    outbox,
    sender,
    hostLabel,
    models: (ref, projectId, current) => watchModels(ref.environmentId, projectId, current),
  };
  const opened = new Set<ThreadHandle>();
  const newThreadModels = new Map<string, ReturnType<typeof watchModels>>();

  const search = createSearch({ atoms, registry, overview, searchable });
  const machines = createMachines({ atoms, registry, home, overview, hostLabel });

  // A crash between copying a file and saving its draft leaves the copy behind.
  dropStrayFiles(
    folders.state,
    new Set([
      ...drafts.files(),
      ...outbox.get().flatMap((entry) => entry.attachments.map((file) => file.id)),
    ]),
    Date.now(),
  );

  return {
    ...createTriage(services),
    ...search,
    ...createSuggest(services),
    ...createDiffs(services),
    ...createProjects(services),
    older: settled.older,
    loadOlder: settled.loadOlder,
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
      outbox.forget(environmentId);
      drafts.forget(environmentId);
      removeFile(cacheOf(folders.cache, environmentId));
      return forgotten;
    },
    close: async () => {
      for (const handle of opened) handle.close();
      machines.close();
      settled.close();
      if (wake !== null) clearTimeout(wake.timer);
      sender.close();
      for (const models of newThreadModels.values()) models.close();
      for (const stop of stops) stop();
      registry.dispose();
    },
  };
}
