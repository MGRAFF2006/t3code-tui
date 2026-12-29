/** The connected part of the client. Loaded after the first screen because Effect and client-runtime are heavy. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import {
  ConnectionOnboarding,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, ThreadId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createAtoms } from "./atoms.ts";
import { cacheOf } from "./cache.ts";
import type { Drafts } from "./drafts.ts";
import { commandResult, done, failure } from "./errors.ts";
import { type ClientFolders, removeFile } from "./files.ts";
import { findLocalServer, issuePairingCode, type LocalServer, readRunningServer } from "./local.ts";
import { defaultModel, modelChoices } from "./models.ts";
import type { Outbox } from "./outbox.ts";
import { createOverviewAtom } from "./rows.ts";
import { createSender } from "./send.ts";
import { createSignal, keepRows, type Source } from "./signal.ts";
import { createVisits, openThread, type ThreadServices } from "./thread.ts";
import type { ModelChoice, Overview, Result, T3Client } from "./types.ts";

const CONNECT_WAIT_MS = 15_000;
const LOCAL_CHECK_MS = 1_000;
const QUIET = { reportFailure: false } as const;

export interface LiveInput {
  readonly folders: ClientFolders;
  readonly home: string;
  readonly overview: Source<Overview>;
  readonly drafts: Drafts;
  readonly outbox: Outbox;
}

export type LiveClient = Omit<T3Client, "overview">;

export function startLive(input: LiveInput): LiveClient {
  const { folders, home, overview, drafts, outbox } = input;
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
  const overviewAtom = createOverviewAtom({
    atoms,
    clockAtom,
    draftsAtom,
    onNextWake,
    initial: overview.get(),
  });
  stops.push(registry.subscribe(overviewAtom, overview.set, { immediate: true }));

  const hostLabel = (environmentId: EnvironmentId) =>
    overview.get().hosts.find((host) => host.environmentId === environmentId)?.label ??
    "This machine";
  const sender = createSender({ atoms, registry, outbox, hostLabel });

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
  const visits = createVisits(services);
  const newThreadModels = new Map<string, ReturnType<typeof watchModels>>();

  const register = createRuntimeCommand(atoms.runtime, {
    label: "tui:pair",
    execute: (pairing: ConnectionOnboarding.PairingConnectionInput) =>
      ConnectionOnboarding.ConnectionOnboarding.pipe(
        Effect.flatMap((onboarding) => onboarding.registerPairing(pairing)),
      ),
  });
  const moveAddress = createRuntimeCommand(atoms.runtime, {
    label: "tui:move-address",
    execute: (change: ConnectionOnboarding.BearerConnectionUpdateInput) =>
      ConnectionOnboarding.ConnectionOnboarding.pipe(
        Effect.flatMap((onboarding) => onboarding.updateBearer(change)),
      ),
  });

  const phaseOf = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId));
  /** Waits for a verdict: connected, refused, or still trying after a while. */
  const settled = (environmentId: EnvironmentId) =>
    new Promise<Result>((resolve) => {
      const finish = (result: Result) => {
        clearTimeout(limit);
        stop();
        resolve(result);
      };
      const problem = () =>
        overview.get().hosts.find((host) => host.environmentId === environmentId)?.problem ??
        `${hostLabel(environmentId)} did not answer. Check that it is awake and T3 Code is running there.`;
      const check = () => {
        const phase = phaseOf(environmentId);
        if (phase === "connected") finish(done);
        else if (phase === "error" || phase === "unsupported") finish(failure(problem()));
      };
      const limit = setTimeout(() => finish(failure(problem())), CONNECT_WAIT_MS);
      const stop = registry.subscribe(atoms.presentations.connectionPhaseAtom(environmentId), () =>
        queueMicrotask(check),
      );
      queueMicrotask(check);
    });

  const ready = () =>
    new Promise<void>((resolve) => {
      let stop = () => {};
      const check = () => {
        const { _tag } = registry.get(atoms.catalog.catalogAtom);
        const { isReady } = registry.get(atoms.catalog.catalogValueAtom);
        if (!isReady && _tag !== "Failure") return;
        stop();
        resolve();
      };
      stop = registry.subscribe(atoms.catalog.catalogAtom, () => queueMicrotask(check));
      check();
    });

  let local: LocalServer | null = null;
  /** The server start a new code was asked for, so a refusal cannot loop. */
  let pairedStart: string | null = null;

  const pairLocal = async (server: LocalServer): Promise<Result> => {
    pairedStart = server.startedAt;
    const issued = await issuePairingCode(server);
    if (!issued.ok) return issued;
    const paired = await runAtomCommand(
      registry,
      register,
      { host: server.origin, pairingCode: issued.code },
      { reportFailure: false },
    );
    return commandResult(paired, "This machine", "T3 Code on this machine refused this client.");
  };

  const followLocal = async (server: LocalServer): Promise<Result> => {
    const environmentId = EnvironmentId.make(server.environmentId);
    const entry = registry.get(atoms.catalog.catalogValueAtom).entries.get(environmentId);
    const saved = entry && connectionRoutes(entry).map(routeHttpBaseUrl);
    if (!saved) return pairLocal(server);
    if (!saved.some((url) => url !== null && new URL(url).origin === server.origin)) {
      const moved = await runAtomCommand(
        registry,
        moveAddress,
        { environmentId, httpBaseUrl: server.origin },
        { reportFailure: false },
      );
      return moved._tag === "Success" ? done : pairLocal(server);
    }
    if (phaseOf(environmentId) === "error" && pairedStart !== server.startedAt)
      return pairLocal(server);
    if (phaseOf(environmentId) !== "connected")
      await runAtomCommand(registry, atoms.catalog.retryNow, environmentId, {
        reportFailure: false,
      });
    return done;
  };

  // The supervisor retries the saved address on its own. It cannot know that a restarted server
  // listens elsewhere, is back already, or no longer accepts the saved access.
  let checking = false;
  const checkLocal = async () => {
    if (local === null || checking) return;
    if (phaseOf(EnvironmentId.make(local.environmentId)) === "connected") return;
    checking = true;
    try {
      const running = readRunningServer(home);
      if (running === null) return;
      const refused = phaseOf(EnvironmentId.make(local.environmentId)) === "error";
      if (running.startedAt === local.startedAt && !(refused && pairedStart !== running.startedAt))
        return;
      const server = await findLocalServer(home);
      if ("ok" in server || server.environmentId !== local.environmentId) return;
      local = server;
      await followLocal(server);
    } finally {
      checking = false;
    }
  };
  const localTimer = setInterval(() => void checkLocal(), LOCAL_CHECK_MS);
  localTimer.unref?.();

  let connecting: Promise<Result> | null = null;
  const connectLocal = async (): Promise<Result> => {
    const server = await findLocalServer(home);
    if ("ok" in server) return server;
    await ready();
    const { problem } = overview.get();
    if (problem !== null) return failure(problem);
    const followed = await followLocal(server);
    if (!followed.ok) return followed;
    local = server;
    const environmentId = EnvironmentId.make(server.environmentId);
    const result = await settled(environmentId);
    if (result.ok || phaseOf(environmentId) !== "error" || pairedStart === server.startedAt)
      return result;
    // The saved access was refused, for example after it was revoked on the server.
    const paired = await pairLocal(server);
    return paired.ok ? settled(environmentId) : paired;
  };

  return {
    settle: async ({ environmentId, threadId }, settled) =>
      commandResult(
        settled
          ? await runAtomCommand(
              registry,
              atoms.commands.settle,
              {
                environmentId,
                input: { threadId },
              },
              QUIET,
            )
          : await runAtomCommand(
              registry,
              atoms.commands.unsettle,
              {
                environmentId,
                input: { threadId, reason: "user" },
              },
              QUIET,
            ),
        hostLabel(environmentId),
        "The thread could not be moved.",
      ),
    snooze: async ({ environmentId, threadId }, time) =>
      commandResult(
        time === null
          ? await runAtomCommand(
              registry,
              atoms.commands.unsnooze,
              {
                environmentId,
                input: { threadId, reason: "user" },
              },
              QUIET,
            )
          : await runAtomCommand(
              registry,
              atoms.commands.snooze,
              {
                environmentId,
                input: { threadId, snoozedUntil: new Date(time).toISOString() },
              },
              QUIET,
            ),
        hostLabel(environmentId),
        "The thread could not be snoozed.",
      ),
    markUnread: async ({ environmentId, threadId }) =>
      commandResult(
        await runAtomCommand(
          registry,
          atoms.commands.markUnread,
          {
            environmentId,
            input: { threadId },
          },
          QUIET,
        ),
        hostLabel(environmentId),
        "The thread could not be marked unread.",
      ),
    rename: async ({ environmentId, threadId }, title) =>
      title.trim() === ""
        ? failure("A title cannot be empty.")
        : commandResult(
            await runAtomCommand(
              registry,
              atoms.commands.updateMetadata,
              {
                environmentId,
                input: { threadId, title: title.trim() },
              },
              QUIET,
            ),
            hostLabel(environmentId),
            "The thread could not be renamed.",
          ),
    open: (ref) => openThread(services, visits, ref),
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
    startThread: async ({ environmentId, projectId, text, model, worktree }) => {
      if (text.trim() === "") return failure("Write a message first.");
      const project = projectOf(environmentId, projectId);
      const config = configOf(environmentId);
      if (!project || !config)
        return failure(`${hostLabel(environmentId)} has not loaded this project yet. Try again.`);
      const selection = model ?? defaultModel(config, projectId, project, Date.now());
      if (!selection)
        return failure(
          `No agent is ready on ${hostLabel(environmentId)}. Set one up in T3 Code's settings.`,
        );
      const ref = { environmentId, threadId: ThreadId.make(crypto.randomUUID()) };
      const { settings } = resolveProjectSettings(config.settings, projectId, project);
      const sent = await sender.send(
        {
          ref,
          text,
          delivery: "send",
          modelSelection: selection,
          runtimeMode: settings.defaultRuntimeMode,
          interactionMode: "default",
          start: {
            projectId,
            title: text.trim().split("\n")[0]!.slice(0, 80),
            worktree: worktree ? { projectCwd: project.workspaceRoot } : null,
          },
        },
        () => {},
      );
      return sent.ok ? { ...sent, ref } : sent;
    },
    connectLocal: () =>
      (connecting ??= connectLocal().finally(() => {
        connecting = null;
      })),
    pair: async (url) => {
      await ready();
      const paired = await runAtomCommand(
        registry,
        register,
        { pairingUrl: url },
        { reportFailure: false },
      );
      if (paired._tag !== "Success")
        return commandResult(paired, "That machine", "This pairing link did not work.");
      return settled(paired.value);
    },
    retry: (environmentId) =>
      void runAtomCommand(registry, atoms.catalog.retryNow, environmentId, {
        reportFailure: false,
      }),
    forget: async (environmentId) => {
      const label = hostLabel(environmentId);
      const removed = await runAtomCommand(registry, atoms.catalog.remove, environmentId, {
        reportFailure: false,
      });
      if (removed._tag !== "Success")
        return commandResult(removed, label, `${label} could not be removed.`);
      if (local?.environmentId === environmentId) local = null;
      drafts.forget((key) => key.startsWith(`${environmentId}:`));
      for (const entry of outbox.get())
        if (entry.environmentId === environmentId) outbox.remove(entry.id);
      removeFile(cacheOf(folders.cache, environmentId));
      return done;
    },
    close: async () => {
      clearInterval(localTimer);
      if (wake !== null) clearTimeout(wake.timer);
      sender.close();
      for (const models of newThreadModels.values()) models.close();
      for (const stop of stops) stop();
      registry.dispose();
    },
  };
}
