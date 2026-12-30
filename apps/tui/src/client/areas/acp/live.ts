import {
  acpRegistryAgentConfig,
  acpRegistrySearchInput,
  isConfiguredAcpRegistryAgent,
  isFirstClassAcpAgent,
} from "@t3tools/client-runtime/acp-agents";
import {
  acpSessionFailure,
  acpSessionText,
  canImportAcpSession,
  createAcpSessionList,
} from "@t3tools/client-runtime/acp-sessions";
import {
  newProviderInstance,
  newProviderInstanceId,
  newProviderInstanceIdProblem,
  takenProviderInstanceIds,
} from "@t3tools/client-runtime/new-provider";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { AcpRegistrySearchAgent } from "@t3tools/contracts/acpRegistry";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { act, ask, askQuery, type Asker } from "../../ask.ts";
import { done, failure, notConnected } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Failure, Result } from "../../types.ts";
import type { AcpArea, AgentSessionsState } from "./types.ts";

const DRIVER = ProviderDriverKind.make("acpRegistry");
const QUIET = { reportFailure: false } as const;
const CANNOT_TAKE = "This agent cannot open a session again that it kept by itself.";
const BUSY = "One moment, another one is not done yet.";

export function createAcp(services: Asker): AcpArea {
  const { atoms, registry, hostLabel } = services;
  const configOf = (environmentId: EnvironmentId) =>
    registry.get(atoms.server.configValueAtom(environmentId));
  const isConnected = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";

  const search = (environmentId: EnvironmentId, query: string) =>
    askQuery(
      services,
      atoms.server.searchAcpRegistry({ environmentId, input: acpRegistrySearchInput(query) }),
      environmentId,
      "The registry of agents could not be read.",
    );
  const add = async (
    environmentId: EnvironmentId,
    name: string,
    agentConfig: Record<string, unknown>,
    prepare: () => Promise<Result>,
  ): Promise<{ readonly ok: true; readonly id: ProviderInstanceId } | Failure> => {
    const config = configOf(environmentId);
    if (config === null || !isConnected(environmentId))
      return failure(notConnected(hostLabel(environmentId)));
    if (!isManagedDriverAllowed(config.managedPolicy, DRIVER))
      return failure("The policy of this machine does not allow agents of this kind.");
    const draft = {
      driver: DRIVER,
      label: name,
      accentColor: "",
      instanceIdOverride: null,
      config: agentConfig,
    };
    const taken = takenProviderInstanceIds(config.settings);
    const id = newProviderInstanceId(draft, taken);
    const problem = newProviderInstanceIdProblem(id, taken);
    if (problem !== null) return failure(problem);
    const prepared = await prepare();
    if (!prepared.ok) return prepared;
    const instanceId = ProviderInstanceId.make(id);
    const made = await act(
      services,
      atoms.server.updateSettings,
      environmentId,
      {
        patch: {},
        providerInstanceMutation: {
          operation: "create",
          instanceId,
          instance: newProviderInstance(draft),
        },
      },
      "The agent could not be added.",
    );
    return made.ok ? { ok: true, id: instanceId } : made;
  };

  return {
    registryAgents: async (environmentId, query) => {
      const found = await search(environmentId, query);
      if (!found.ok) return found;
      const instances = configOf(environmentId)?.settings.providerInstances ?? {};
      return {
        ok: true,
        agents: found.value.agents
          // T3 runs these as agents of its own. They are added by their name.
          .filter((agent) => !isFirstClassAcpAgent(agent))
          .map(({ id, name, version, description, authors, website, repository }) => ({
            id,
            name,
            version,
            description,
            authors,
            website: website ?? repository,
            added: isConfiguredAcpRegistryAgent(instances, id),
          })),
      };
    },
    addRegistryAgent: async (environmentId, agentId) => {
      const found = await search(environmentId, "");
      if (!found.ok) return found;
      let agent: AcpRegistrySearchAgent | undefined = found.value.agents.find(
        ({ id }) => id === agentId,
      );
      if (!agent) {
        // The registry can hold more than one list shows.
        const narrow = await search(environmentId, agentId);
        agent = narrow.ok ? narrow.value.agents.find(({ id }) => id === agentId) : undefined;
      }
      if (!agent) return failure("The registry does not have this agent any more.");
      return add(environmentId, agent.name, acpRegistryAgentConfig(agent), async () => {
        const prepared = await ask(
          services,
          atoms.server.prepareAcpRegistryAgent,
          environmentId,
          { agentId: agent.id },
          "The agent could not be downloaded.",
        );
        return prepared.ok ? done : prepared;
      });
    },
    addCommandAgent: (environmentId, { name, command, arguments: args }) => {
      if (name.trim() === "") return Promise.resolve(failure("Enter a name."));
      if (command.trim() === "")
        return Promise.resolve(failure("Enter the command that starts the agent."));
      return add(
        environmentId,
        name,
        {
          source: "local",
          commandPath: command.trim(),
          ...(args.length > 0 && { commandArgs: args }),
        },
        async () => done,
      );
    },
    agentSessions: (environmentId, instanceId, projectId) => {
      const list = createAcpSessionList({ environmentId, instanceId, projectId });
      const provider = () =>
        configOf(environmentId)?.providers.find((one) => one.instanceId === instanceId);
      let canRemove = provider()?.nativeSessions?.canDelete === true;
      const show = (): AgentSessionsState => {
        const { sessions, nextCursor, loaded, loading, failure: failed, ...busy } = list.getState();
        const one = provider();
        return {
          loading: loading || (!loaded && failed === null),
          problem: failed === null ? null : acpSessionFailure(failed),
          sessions: sessions.map((session) => {
            const at = session.updatedAt === null ? Number.NaN : Date.parse(session.updatedAt);
            return {
              id: session.sessionId,
              title: acpSessionText(session).name,
              at: Number.isNaN(at) ? null : at,
              thread:
                session.importedThreadId === null
                  ? null
                  : { environmentId, threadId: session.importedThreadId },
              unfinished: session.nativeHistoryPending === true,
            };
          }),
          more: nextCursor !== null,
          cannotTake: one !== undefined && !canImportAcpSession(one) ? CANNOT_TAKE : null,
          canRemove,
          busy: busy.importingId ?? busy.deletingId,
        };
      };
      const state = createSignal(show());
      const stop = list.subscribe(() => queueMicrotask(() => state.set(keep(state.get(), show()))));
      const load = async (cursor?: string): Promise<Result> => {
        if (!isConnected(environmentId)) return failure(notConnected(hostLabel(environmentId)));
        const result = await list.load(async (target) => {
          const answer = await runAtomCommand(
            registry,
            atoms.server.listAcpRegistrySessions,
            target,
            QUIET,
          );
          // The agent says what it can only once it runs.
          if (answer._tag === "Success") ({ canDelete: canRemove } = answer.value);
          return answer;
        }, cursor);
        const problem = result && acpSessionFailure(result);
        return problem == null ? done : failure(problem);
      };
      const find = (id: string) =>
        list.getState().sessions.find(({ sessionId }) => sessionId === id);
      void load();
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: () => load(),
        loadMore: async () => {
          const { nextCursor } = list.getState();
          return nextCursor === null ? done : load(nextCursor);
        },
        take: async (id) => {
          const session = find(id);
          if (!session) return failure("This session is not there any more.");
          const { cannotTake } = show();
          if (cannotTake !== null) return failure(cannotTake);
          const result = await list.importSession(session, (target) =>
            runAtomCommand(registry, atoms.server.importAcpRegistrySession, target, QUIET),
          );
          if (result === null) return failure(BUSY);
          return result._tag === "Success"
            ? { ok: true, ref: { environmentId, threadId: result.value.threadId } }
            : failure(acpSessionFailure(result) ?? "The session could not be taken over.");
        },
        remove: async (id) => {
          const session = find(id);
          if (!session) return failure("This session is not there any more.");
          if (session.importedThreadId !== null)
            return failure("A thread goes on with this session. Delete the thread instead.");
          if (!canRemove) return failure("This agent cannot delete a session.");
          const result = await list.deleteSession(session, (target) =>
            runAtomCommand(registry, atoms.server.deleteAcpRegistrySession, target, QUIET),
          );
          if (result === null) return failure(BUSY);
          const problem = acpSessionFailure(result);
          return problem === null ? done : failure(problem);
        },
        close: stop,
      };
    },
  };
}
