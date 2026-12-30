/** Reads and changes the tools of a machine or of one of its projects, with the rules of T3's own settings page. */
import {
  type McpServerFormMode,
  saveServerDraft,
  siblingServers,
  takenServerNames,
} from "@t3tools/client-runtime/mcp-server-form";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  canSetMcpStartup,
  configOf,
  createMcpFailuresAtom,
  type McpServerCommands,
  mcpFailuresInScope,
  projectMcpServerConfigs,
  removeMcpServer,
  saveMcpServerPatch,
} from "@t3tools/client-runtime/tools-settings";
import { suggestMcpServerName } from "@t3tools/contracts/agentTools";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  codexMcpToolApprovalKey,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { commandResult, errorSentence, failure, onlyRead } from "../../errors.ts";
import { createWrites } from "../../ordered-writes.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { draftFrom, formOf, problemOf } from "./form.ts";
import type { ToolArea, Tools, ToolsState } from "./types.ts";
import { approvalsOf, serversOf, skillsOf } from "./view.ts";

const GONE = "This server is not there any more.";
const NOT_SAVED = "The tools could not be saved.";
const QUIET = { reportFailure: false } as const;

export function createTools(services: Asker): ToolArea {
  const { atoms, registry, hostLabel } = services;
  const { server } = atoms;
  const failuresAtom = createMcpFailuresAtom({
    presentationsAtom: atoms.presentations.presentationsAtom,
    providersByEnvironmentAtom: atoms.presentations.providersByEnvironmentAtom,
  });
  return {
    tools: (environmentId, projectId): Tools => {
      const configAtom = server.configValueAtom(environmentId);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);
      const machineAtom = server.mcpGatewayServers({ environmentId, input: {} });
      const projectAtom = projectId
        ? server.mcpGatewayServers({ environmentId, input: { projectId } })
        : null;
      const agentsAtom = server.agentMcpServers({ environmentId, input: {} });
      const listAtom = server.toolsList({
        environmentId,
        input: projectId ? { projectId } : {},
      });

      const rightsOf = (get: { <A>(atom: Atom.Atom<A>): A }) => {
        const session = AsyncResult.getOrElse(get(sessionAtom), () => null);
        const may = (scope: Parameters<typeof sessionGrantsScope>[1]) =>
          session !== null && sessionGrantsScope(session, scope);
        return {
          known: !AsyncResult.isInitial(get(sessionAtom)),
          canManage: may(AuthProvidersManageScope),
          canWrite: may(AuthSettingsWriteScope),
        };
      };
      const stateAtom = Atom.make((get): ToolsState => {
        const config = get(configAtom);
        const { known, canManage, canWrite } = rightsOf(get);
        if (config === null || !known)
          return {
            loading: true,
            problem: null,
            servers: [],
            skills: [],
            approvals: [],
            serversLocked: null,
            locked: null,
          };
        const list = get(listAtom);
        const machine = AsyncResult.getOrElse(get(machineAtom), () => null);
        const project = projectAtom && AsyncResult.getOrElse(get(projectAtom), () => null);
        const facts = {
          settings: config.settings,
          providers: config.providers,
          projectId,
          machine: machine?.servers ?? null,
          // An older server ignores the project and answers with the servers of the machine.
          project: project?.projectId === projectId ? (project?.servers ?? null) : null,
          // Their configurations can name private addresses, so T3 shows them only to who manages agents.
          agents:
            canManage && projectId === undefined
              ? (AsyncResult.getOrElse(get(agentsAtom), () => null)?.servers ?? null)
              : null,
          failures: mcpFailuresInScope(
            get(failuresAtom),
            environmentId,
            projectId ? [projectId] : null,
          ),
          list: AsyncResult.getOrElse(list, () => null),
          canManage,
          canWrite,
          projectTitle: (id: ProjectId) =>
            get(atoms.projects.projectAtom({ environmentId, projectId: id }))?.title ??
            "a project that is gone",
        };
        return {
          loading: list._tag === "Initial" || (list.waiting && facts.list === null),
          problem:
            list._tag === "Failure"
              ? errorSentence(
                  Cause.squash(list.cause),
                  hostLabel(environmentId),
                  "The skills could not be read.",
                )
              : null,
          servers: serversOf(facts),
          skills: skillsOf(facts),
          approvals: approvalsOf(facts),
          serversLocked: !canManage
            ? onlyRead(hostLabel(environmentId))
            : projectId && config.environment.capabilities.projectMcpServerEdits !== true
              ? "T3 on this machine is too old for servers of a single project."
              : null,
          locked: canWrite ? null : onlyRead(hostLabel(environmentId)),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              servers: keepRows(before.servers, next.servers, ({ id }) => id),
              skills: keepRows(before.skills, next.skills, ({ name }) => name),
            }),
          );
        }),
      );

      const { inOrder, write } = createWrites(services, environmentId, NOT_SAVED);
      /** One at a time, each from the settings that the one before left: T3 takes what a project set as a whole. */
      const changed = (
        blocked: () => string | null,
        change: (now: ServerSettings) => {
          readonly patch: ServerSettingsPatch;
          readonly isThere: (settings: ServerSettings) => boolean;
        },
      ) =>
        inOrder(blocked, ({ settings: now }) => {
          const next = change(now);
          return write(next.patch, (config) => next.isThere(config.settings));
        });
      const settings = (): ServerSettings | null => registry.get(configAtom)?.settings ?? null;
      const patch = (change: ServerSettingsPatch, fallback = NOT_SAVED): Promise<Result> =>
        act(services, server.updateSettings, environmentId, { patch: change }, fallback);
      const commands: McpServerCommands = {
        signOut: (input) =>
          runAtomCommand(registry, server.mcpGatewaySignOut, { environmentId, input }, QUIET),
        save: (change) =>
          runAtomCommand(
            registry,
            server.updateSettings,
            { environmentId, input: { patch: change } },
            QUIET,
          ),
      };
      /** A change of one project replaces everything the project set, so the rest goes along. */
      const inProject = (
        now: ServerSettings,
        id: ProjectId,
        change: Partial<ServerSettings["projectSettingsOverrides"][ProjectId]>,
      ): ServerSettingsPatch => ({
        projectSettingsOverrides: {
          [id]: { ...now.projectSettingsOverrides[id], ...change },
        },
      });
      /** The server as it is saved right now, whatever the page showed. */
      const find = (id: string) => {
        const now = settings();
        const [from, name] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
        if (now === null) return null;
        const row = state.get().servers.find((candidate) => candidate.id === id);
        const config =
          from === "project" && projectId
            ? configOf(projectMcpServerConfigs(now, projectId), name)
            : from === "machine"
              ? configOf(now.mcpServers, name)
              : undefined;
        const copy =
          from === "agent"
            ? AsyncResult.getOrElse(registry.get(agentsAtom), () => null)?.servers.find(
                (candidate) => candidate.name === name,
              )
            : undefined;
        return row && (config || copy) ? { now, from, name, row, config, copy } : null;
      };
      const modeOf = (id: string): McpServerFormMode | null => {
        const found = find(id);
        if (found?.config)
          return {
            kind: "edit",
            name: found.name,
            config: found.config,
            ...(found.from === "project" && projectId ? { projectId } : {}),
          };
        return found?.copy?.transport
          ? {
              kind: "import",
              name: suggestMcpServerName(found.name, new Set(Object.keys(found.now.mcpServers))),
              server: found.copy,
            }
          : null;
      };
      const gateway = (id: string) => {
        const found = find(id);
        return found?.config && found.row.can.signIn
          ? {
              server: found.name,
              ...(found.from === "project" && projectId ? { projectId } : {}),
            }
          : null;
      };

      return {
        get: state.get,
        subscribe: state.subscribe,
        turnServer: async (id, on) => {
          const found = find(id);
          if (!found) return failure(GONE);
          const { name, from, row } = found;
          if (!row.can.turn)
            return failure(state.get().serversLocked ?? row.note ?? state.get().locked ?? GONE);
          // T3 changes these one by one.
          if (from === "agent") return patch({ setAgentMcpServerOff: { name, off: !on } });
          if (from === "project" || projectId === undefined)
            return inOrder(
              () => null,
              async () => {
                const config = find(id)?.config;
                return config
                  ? write(
                      saveMcpServerPatch(
                        name,
                        { ...config, enabled: on },
                        from === "project" ? projectId : undefined,
                      ),
                      () => find(id)?.config?.enabled === on,
                    )
                  : failure(GONE);
              },
            );
          return changed(
            () => null,
            (now) => ({
              patch: inProject(now, projectId, {
                mcpServers: {
                  ...now.projectSettingsOverrides[projectId]?.mcpServers,
                  [name]: { enabled: on },
                },
              }),
              isThere: ({ projectSettingsOverrides }) =>
                projectSettingsOverrides[projectId]?.mcpServers?.[name]?.enabled === on,
            }),
          );
        },
        turnSkill: (name, on) => {
          const isIt = (skill: string) => skill.toLowerCase() === name.toLowerCase();
          const locked = () => state.get().locked;
          if (projectId)
            return changed(locked, (now) => ({
              patch: inProject(now, projectId, {
                disabledSkills: {
                  ...now.projectSettingsOverrides[projectId]?.disabledSkills,
                  [name]: !on,
                },
              }),
              isThere: ({ projectSettingsOverrides }) =>
                projectSettingsOverrides[projectId]?.disabledSkills?.[name] === !on,
            }));
          return changed(locked, (now) => {
            const others = now.disabledSkills.filter((skill) => !isIt(skill));
            return {
              patch: { disabledSkills: on ? others : [...others, name] },
              isThere: ({ disabledSkills }) => disabledSkills.some(isIt) === !on,
            };
          });
        },
        followMachine: async (what, name) => {
          if (projectId === undefined) return failure("This is the page of the machine.");
          const own = (now: ServerSettings) => now.projectSettingsOverrides[projectId] ?? {};
          if (what === "server")
            return changed(
              () => {
                const now = settings();
                return now !== null && own(now).mcpServers?.[name]?.transport
                  ? "This server belongs to the project. Remove it instead."
                  : null;
              },
              (now) => {
                const { [name]: _gone, ...mcpServers } = own(now).mcpServers ?? {};
                return {
                  patch: inProject(now, projectId, { mcpServers }),
                  isThere: (next) => own(next).mcpServers?.[name] === undefined,
                };
              },
            );
          const isIt = (skill: string) => skill.toLowerCase() === name.toLowerCase();
          return changed(
            () => null,
            (now) => ({
              patch: inProject(now, projectId, {
                disabledSkills: Object.fromEntries(
                  Object.entries(own(now).disabledSkills ?? {}).filter(([skill]) => !isIt(skill)),
                ),
              }),
              isThere: (next) => !Object.keys(own(next).disabledSkills ?? {}).some(isIt),
            }),
          );
        },
        form: async (id) => {
          const now = settings();
          const mode = id === null ? ({ kind: "add" } as const) : modeOf(id);
          return now === null || mode === null
            ? failure(GONE)
            : { ok: true, form: formOf(mode, now) };
        },
        save: async (id, form) => {
          const config = registry.get(configAtom);
          const { serversLocked } = state.get();
          if (config === null || serversLocked !== null) return failure(serversLocked ?? GONE);
          const mode = id === null ? ({ kind: "add" } as const) : modeOf(id);
          if (mode === null) return failure(GONE);
          const now = config.settings;
          const draft = draftFrom(mode, now, form);
          // A new one of a project stands among those of the project; T3's form only adds to the machine.
          const toProject = mode.kind === "add" ? projectId : undefined;
          const siblings = toProject
            ? projectMcpServerConfigs(now, toProject)
            : siblingServers(now, mode);
          const problem = problemOf(draft, takenServerNames(mode, Object.keys(siblings)));
          if (problem !== null) return failure(problem);
          const { result } = await saveServerDraft(mode, draft, {
            signOut: commands.signOut,
            save: (change) => {
              const added = toProject && change.mcpServers?.[draft.name.trim() as never];
              return commands.save(
                added && toProject
                  ? saveMcpServerPatch(
                      draft.name.trim(),
                      { ...(added as object), eager: form.everySession } as never,
                      toProject,
                    )
                  : change,
              );
            },
            hasServer: (name) => {
              const latest = settings();
              return latest !== null && configOf(siblingServers(latest, mode), name) !== undefined;
            },
            canSetStartup: canSetMcpStartup(config.managedPolicy),
          });
          return result === null
            ? failure(GONE)
            : commandResult(result, hostLabel(environmentId), NOT_SAVED);
        },
        remove: async (id) => {
          const found = find(id);
          if (!found?.config) return failure(GONE);
          if (!found.row.can.remove)
            return failure(state.get().serversLocked ?? "Remove it on the page of the machine.");
          return commandResult(
            await removeMcpServer(
              found.name,
              {
                transport: found.config.transport,
                ...(found.from === "project" && projectId ? { projectId } : {}),
              },
              commands,
            ),
            hostLabel(environmentId),
            "The server could not be removed.",
          );
        },
        signIn: async (id) => {
          const target = gateway(id);
          if (target === null) return failure("There is no sign-in for this server.");
          const started = await ask(
            services,
            server.mcpGatewaySignInStart,
            environmentId,
            target,
            "The sign-in could not be started.",
          );
          return started.ok ? { ok: true, url: started.value.authorizationUrl } : started;
        },
        finishSignIn: async (id, address) => {
          const target = gateway(id);
          if (target === null) return failure("There is no sign-in for this server.");
          if (!URL.canParse(address.trim()))
            return failure("Paste the whole address the browser ended at. It starts with http.");
          return act(
            services,
            server.mcpGatewaySignInComplete,
            environmentId,
            { ...target, callbackUrl: address.trim() },
            "The sign-in did not work. Start it again.",
          );
        },
        signOut: async (id) => {
          const found = find(id);
          if (!found?.config || !found.row.signedIn)
            return failure("T3 is not signed in to this server.");
          return act(
            services,
            server.mcpGatewaySignOut,
            environmentId,
            {
              server: found.name,
              ...(found.from === "project" && projectId ? { projectId } : {}),
            },
            "Signing out did not work.",
          );
        },
        forgetApproval: async (id) => {
          const now = settings();
          const { locked } = state.get();
          if (now === null || locked !== null) return failure(locked ?? GONE);
          const approval = now.codexMcpToolApprovals.find(
            (one) => codexMcpToolApprovalKey(one) === id,
          );
          return approval
            ? patch({ revokeCodexMcpToolApprovals: [approval] })
            : failure("This approval is not there any more.");
        },
        refresh: () => {
          registry.refresh(machineAtom);
          if (projectAtom !== null) registry.refresh(projectAtom);
          registry.refresh(agentsAtom);
          registry.refresh(listAtom);
        },
        close: stop,
      };
    },
  };
}
