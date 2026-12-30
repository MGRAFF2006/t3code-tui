/** Starts a thread with T3's defaults for model, access and branch. */
// oxlint-disable effecttsgo/global-date -- the edge between atoms and the interface
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Schema from "effect/Schema";
import { ask } from "./ask.ts";
import { newThreadDraft } from "./drafts.ts";
import { failure } from "./errors.ts";
import { defaultModel } from "./models.ts";
import type { ThreadServices } from "./thread.ts";
import type { Failure, T3Client } from "./types.ts";
import type { StartInput } from "./worker/protocol.ts";

const TITLE_LENGTH = 80;
const isRuntimeMode = Schema.is(RuntimeMode);
/** T3's apps keep these names to themselves. */
const ACCESS: Readonly<Record<RuntimeMode, string>> = {
  "approval-required": "Supervised",
  "auto-accept-edits": "Auto-accept edits",
  auto: "Auto",
  "full-access": "Full access",
};

/**
 * Why a thread must not start like this. An agent that cannot work as carefully as asked would do it with more access than
 * anyone agreed to, so nothing here ever falls back to another access.
 */
export function accessProblem(
  mode: RuntimeMode,
  provider:
    | (Parameters<typeof resolveProviderInstanceDisplayName>[0] &
        Pick<ServerProvider, "supportedRuntimeModes">)
    | undefined,
): string | null {
  if (!isRuntimeMode(mode)) return "This client does not know the access that was chosen.";
  return provider?.supportedRuntimeModes?.includes(mode) === false
    ? `${resolveProviderInstanceDisplayName(provider)} cannot work with "${ACCESS[mode]}". Choose another agent or another access.`
    : null;
}

export async function startThread(
  services: ThreadServices,
  {
    id,
    threadId,
    environmentId,
    projectId,
    text,
    attachments,
    model,
    workspace,
    runtimeMode,
    interactionMode,
  }: StartInput,
): ReturnType<T3Client["startThread"]> {
  const { atoms, registry, sender, hostLabel } = services;
  if (text.trim() === "" && attachments.length === 0) return failure("Write a message first.");
  const host = hostLabel(environmentId);
  const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  const config = registry.get(atoms.server.configValueAtom(environmentId));
  if (!project || !config) return failure(`${host} has not loaded this project yet. Try again.`);
  const selection = model ?? defaultModel(config, projectId, project, Date.now());
  if (!selection) return failure(`No agent is ready on ${host}. Set one up in T3 Code's settings.`);
  const { settings } = resolveProjectSettings(config.settings, projectId, project);

  const mode = runtimeMode ?? settings.defaultRuntimeMode;
  const refused = accessProblem(
    mode,
    config.providers.find(({ instanceId }) => instanceId === selection.instanceId),
  );
  if (refused !== null) return failure(refused);

  /** A new worktree starts from the default branch, else the current one, as in the other clients. */
  const defaultBranch = async (): Promise<string | Failure> => {
    const listed = await ask(
      services,
      atoms.readRefs,
      environmentId,
      { cwd: project.workspaceRoot, limit: 100 },
      "The branches of this project could not be read.",
    );
    if (!listed.ok) return listed;
    const { isRepo, refs } = listed.value;
    const branch =
      refs.find((ref) => ref.isDefault)?.name ??
      refs.find((ref) => !ref.isRemote && ref.current)?.name;
    return !isRepo || branch === undefined
      ? failure(`${project.title} has no Git branch to copy. Start without a worktree.`)
      : branch;
  };
  const base = workspace.kind === "worktree" ? (workspace.base ?? (await defaultBranch())) : null;
  if (base !== null && typeof base !== "string") return base;

  const ref = { environmentId, threadId };
  const sent = await sender.send({
    id,
    ref,
    text,
    delivery: "send",
    modelSelection: selection,
    runtimeMode: mode,
    interactionMode: interactionMode ?? "default",
    attachments,
    draftKey: newThreadDraft(environmentId, projectId),
    sourcePlan: null,
    start: {
      projectId,
      title: (text.trim().split("\n")[0] || attachments[0]?.name || "New thread").slice(
        0,
        TITLE_LENGTH,
      ),
      worktree:
        workspace.kind === "worktree" && base !== null
          ? {
              projectCwd: project.workspaceRoot,
              baseBranch: base,
              fromOrigin: workspace.fromOrigin ?? settings.newWorktreesStartFromOrigin,
            }
          : null,
      ...(workspace.kind === "existing" && workspace.path !== project.workspaceRoot
        ? { folder: { branch: workspace.branch, worktreePath: workspace.path } }
        : {}),
    },
  });
  return sent.ok ? { ...sent, ref } : sent;
}
