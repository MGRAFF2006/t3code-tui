/** What is known of the servers, skills and approvals of a machine or one of its projects, as rows. Pure. */
import { resolveT3McpToolPresentation } from "@t3tools/shared/t3McpToolPresentation";
import {
  configOf,
  isAgentMcpServerInT3,
  type McpServerFailure,
  mcpServerNote,
  mcpServerNoteCopy,
  offersMcpSignIn,
  projectMcpServerConfigs,
} from "@t3tools/client-runtime/tools-settings";
import {
  type AgentMcpServer,
  type AgentToolsList,
  type McpServerConfig,
  mcpServerTransportSummary,
} from "@t3tools/contracts/agentTools";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { McpGatewayServer } from "@t3tools/contracts/provider";
import type { ServerProvider } from "@t3tools/contracts/server";
import { codexMcpToolApprovalKey, type ServerSettings } from "@t3tools/contracts/settings";
import { isAgentMcpServerOff } from "@t3tools/shared/agentTools";
import { mSource } from "gt-i18n";
import type { ToolApproval, ToolServer, ToolSkill } from "./types.ts";

export interface Known {
  readonly settings: ServerSettings;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly projectId: ProjectId | undefined;
  /** How T3 is signed in to each. Missing while it asks. */
  readonly machine: ReadonlyArray<McpGatewayServer> | null;
  readonly project: ReadonlyArray<McpGatewayServer> | null;
  /** What the agents have themselves. null when this client may not see it. */
  readonly agents: ReadonlyArray<AgentMcpServer> | null;
  readonly failures: ReadonlyArray<McpServerFailure>;
  readonly list: AgentToolsList | null;
  readonly canManage: boolean;
  readonly canWrite: boolean;
  readonly projectTitle: (id: ProjectId) => string;
}

const NEEDS_SIGN_IN = "It wants a sign-in before agents can use it.";
const agentsOf = (server: AgentMcpServer) => [...new Set(server.sources.map(({ agent }) => agent))];

/** T3 has no way to try one. */
const UNTRIED = "Whether it starts shows when an agent needs it.";

function serverOf(
  known: Known,
  from: "machine" | "project",
  name: string,
  config: McpServerConfig,
  override: boolean | undefined,
): ToolServer {
  const listed = (from === "machine" ? known.machine : known.project)?.find(
    (server) => server.name === name,
  );
  const failures = known.failures.filter(
    (failure) =>
      failure.name === name &&
      (from === "machine"
        ? failure.definedBy === "settings"
        : failure.definedBy === "project" && failure.projectId === known.projectId),
  );
  const on = override ?? config.enabled;
  const note = listed && mcpServerNote(listed, config);
  const copy = note && mcpServerNoteCopy(note, from === "project");
  const wantsSignIn =
    failures.some(({ signIn }) => signIn !== undefined) || listed?.signIn === "signed-out";
  const state = !on
    ? "off"
    : wantsSignIn
      ? "needs sign-in"
      : failures.length > 0 || listed?.signIn === "unreachable"
        ? "failed"
        : listed === undefined && config.transport.type === "http"
          ? "checking"
          : config.transport.type === "stdio"
            ? "untried"
            : "ready";
  const here = from === "project" || known.projectId === undefined;
  return {
    id: `${from}:${name}`,
    name,
    from,
    kind: config.transport.type === "stdio" ? "command" : "address",
    where: mcpServerTransportSummary(config.transport),
    on,
    switchedHere: override !== undefined,
    onMachine: config.enabled,
    state,
    note:
      state === "needs sign-in"
        ? NEEDS_SIGN_IN
        : failures.length > 0 && on
          ? `${[...new Set(failures.map(({ provider }) => provider))].join(" and ")} could not start it.`
          : copy
            ? [mSource(copy.detail), ...(state === "untried" ? [UNTRIED] : [])].join(" ")
            : state === "untried"
              ? UNTRIED
              : null,
    signedIn: listed?.signIn === "signed-in",
    agents: [],
    can: {
      turn: known.canManage && known.canWrite,
      // A project only turns a server of the machine on and off.
      edit: known.canManage && here,
      remove: known.canManage && here,
      signIn: known.canManage && listed !== undefined && offersMcpSignIn(listed),
      share: false,
    },
  };
}

export function serversOf(known: Known): ReadonlyArray<ToolServer> {
  const { settings, projectId } = known;
  const own = projectId ? projectMcpServerConfigs(settings, projectId) : {};
  const overrides = projectId
    ? (settings.projectSettingsOverrides[projectId]?.mcpServers ?? {})
    : {};
  const byName = (left: ToolServer, right: ToolServer) => left.name.localeCompare(right.name);
  const project = Object.entries(own)
    .map(([name, config]) => serverOf(known, "project", name, config, undefined))
    .toSorted(byName);
  const machine = Object.entries(settings.mcpServers)
    .filter(([name]) => configOf(own, name) === undefined)
    .map(([name, config]) => serverOf(known, "machine", name, config, overrides[name]?.enabled))
    .toSorted(byName);
  // Agents load theirs in every project, so they stand on the machine's page alone.
  const agents = (projectId === undefined ? (known.agents ?? []) : [])
    .filter((server) => !isAgentMcpServerInT3(server, settings.mcpServers))
    .map((server): ToolServer => {
      const failures = known.failures.filter(
        ({ name, definedBy }) => definedBy === "agent" && name === server.name,
      );
      const disabled = server.sources.every((source) => source.disabled === true);
      const on = !disabled && !isAgentMcpServerOff(settings, server.name);
      const wantsSignIn = failures.some(({ signIn }) => signIn !== undefined);
      return {
        id: `agent:${server.name}`,
        name: server.name,
        from: "agent",
        kind: server.transport?.type === "stdio" ? "command" : "address",
        where: server.transport ? mcpServerTransportSummary(server.transport) : "",
        on,
        switchedHere: false,
        onMachine: on,
        state: !on
          ? "off"
          : wantsSignIn
            ? "needs sign-in"
            : failures.length > 0
              ? "failed"
              : "untried",
        note:
          server.unsupported === "sse"
            ? "It speaks an old protocol (SSE), so T3 cannot give it to other agents."
            : disabled
              ? "Turned off in the agent's own configuration."
              : wantsSignIn
                ? "Sign in to it in the agent itself."
                : null,
        signedIn: false,
        agents: agentsOf(server),
        can: {
          turn: known.canWrite && !disabled,
          edit: false,
          remove: false,
          signIn: false,
          share: known.canManage && server.transport !== undefined,
        },
      };
    })
    .toSorted(byName);
  return [...project, ...machine, ...agents];
}

export function skillsOf({
  settings,
  providers,
  projectId,
  list,
}: Known): ReadonlyArray<ToolSkill> {
  const names = new Map(
    providers.map((provider) => [
      provider.instanceId as string,
      provider.displayName ?? provider.driver,
    ]),
  );
  const switched = new Set(
    Object.keys(
      (projectId && settings.projectSettingsOverrides[projectId]?.disabledSkills) || {},
    ).map((name) => name.toLowerCase()),
  );
  return (list?.skills ?? [])
    .map((skill) => ({
      name: skill.name,
      description: skill.description?.trim() || null,
      agents: [...new Set(skill.providers.map((id) => names.get(id) ?? id))],
      on: skill.settingsEnabled,
      switchedHere: switched.has(skill.name.toLowerCase()),
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
}

export const approvalsOf = ({
  settings,
  providers,
  projectId,
  projectTitle,
}: Known): ReadonlyArray<ToolApproval> =>
  settings.codexMcpToolApprovals
    .filter((approval) => projectId === undefined || approval.projectId === projectId)
    .map((approval) => ({
      id: codexMcpToolApprovalKey(approval),
      tool: approval.tool,
      title: resolveT3McpToolPresentation(approval.tool)?.displayName ?? approval.tool,
      agent:
        providers.find(({ instanceId }) => instanceId === approval.instanceId)?.displayName ??
        approval.instanceId,
      projectTitle: projectTitle(approval.projectId),
    }));
