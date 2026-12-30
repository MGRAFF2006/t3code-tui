/** Plain requests to a server that need no shared state here. */
import type { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

export const createRequests = <R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) => ({
  listEntries: createEnvironmentRpcCommand(runtime, {
    label: "tui:list-entries",
    tag: WS_METHODS.projectsListEntries,
  }),
  searchContents: createEnvironmentRpcCommand(runtime, {
    label: "tui:search-contents",
    tag: WS_METHODS.projectsSearchContents,
  }),
  readFile: createEnvironmentRpcCommand(runtime, {
    label: "tui:read-file",
    tag: WS_METHODS.projectsReadFile,
  }),
  writeFile: createEnvironmentRpcCommand(runtime, {
    label: "tui:write-file",
    tag: WS_METHODS.projectsWriteFile,
  }),
  openInEditor: createEnvironmentRpcCommand(runtime, {
    label: "tui:open-in-editor",
    tag: WS_METHODS.shellOpenInEditor,
  }),
  lookupRepository: createEnvironmentRpcCommand(runtime, {
    label: "tui:lookup-repository",
    tag: WS_METHODS.sourceControlLookupRepository,
  }),
  listFolders: createEnvironmentRpcCommand(runtime, {
    label: "tui:list-folders",
    tag: WS_METHODS.workspaceListFolders,
  }),
  taskFolder: createEnvironmentRpcCommand(runtime, {
    label: "tui:task-folder",
    tag: WS_METHODS.workspaceTaskFolder,
  }),
  layoutCommands: createEnvironmentRpcCommand(runtime, {
    label: "tui:layout-commands",
    tag: WS_METHODS.workspaceLayoutCommands,
  }),
  approveLayoutCommands: createEnvironmentRpcCommand(runtime, {
    label: "tui:approve-layout-commands",
    tag: WS_METHODS.workspaceApproveLayoutCommands,
  }),
  browse: createEnvironmentRpcCommand(runtime, {
    label: "tui:browse",
    tag: WS_METHODS.filesystemBrowse,
  }),
  scanFolders: createEnvironmentRpcCommand(runtime, {
    label: "tui:scan-folders",
    tag: WS_METHODS.workspaceScanFolders,
  }),
  workflowDefinitions: createEnvironmentRpcCommand(runtime, {
    label: "tui:workflow-definitions",
    tag: WS_METHODS.workflowsGetDefinition,
  }),
  scanSessions: createEnvironmentRpcCommand(runtime, {
    label: "tui:scan-sessions",
    tag: WS_METHODS.agentSessionsScan,
  }),
  importSessions: createEnvironmentRpcCommand(runtime, {
    label: "tui:import-sessions",
    tag: WS_METHODS.agentSessionsImport,
  }),
  preparePullRequest: createEnvironmentRpcCommand(runtime, {
    label: "tui:prepare-pull-request",
    tag: WS_METHODS.gitPreparePullRequestThread,
  }),
  discoverSourceControl: createEnvironmentRpcCommand(runtime, {
    label: "tui:discover-source-control",
    tag: WS_METHODS.serverDiscoverSourceControl,
  }),
});
