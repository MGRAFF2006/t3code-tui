/** Starts a thread with T3's defaults for model, access and branch. */
// oxlint-disable effecttsgo/global-date, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { errorSentence, failure, notConnected } from "./errors.ts";
import { defaultModel } from "./models.ts";
import type { ThreadServices } from "./thread.ts";
import type { Failure, T3Client } from "./types.ts";

type StartInput = Parameters<T3Client["startThread"]>[0];

const TITLE_LENGTH = 80;

export const newThreadDraft = (environmentId: string, projectId: string) =>
  `new:${environmentId}:${projectId}`;

export async function startThread(
  { atoms, registry, sender, drafts, hostLabel }: ThreadServices,
  { environmentId, projectId, text, model, worktree }: StartInput,
): ReturnType<T3Client["startThread"]> {
  const draftKey = newThreadDraft(environmentId, projectId);
  const draft = drafts.open(draftKey);
  const attachments = draft.get() === text ? draft.attachments.get() : [];
  if (text.trim() === "" && attachments.length === 0) return failure("Write a message first.");
  const host = hostLabel(environmentId);
  const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  const config = registry.get(atoms.server.configValueAtom(environmentId));
  if (!project || !config) return failure(`${host} has not loaded this project yet. Try again.`);
  const selection = model ?? defaultModel(config, projectId, project, Date.now());
  if (!selection) return failure(`No agent is ready on ${host}. Set one up in T3 Code's settings.`);
  const { settings } = resolveProjectSettings(config.settings, projectId, project);

  /** A new worktree starts from the default branch, else the current one, as in the other clients. */
  const worktreeSource = async (): Promise<
    { readonly baseBranch: string; readonly fromOrigin: boolean } | Failure
  > => {
    if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
      return failure(notConnected(host));
    const listed = await runAtomCommand(
      registry,
      atoms.readRefs,
      { environmentId, input: { cwd: project.workspaceRoot, limit: 100 } },
      { reportFailure: false },
    );
    if (listed._tag !== "Success")
      return failure(
        errorSentence(
          squashAtomCommandFailure(listed),
          host,
          "The branches of this project could not be read.",
        ),
      );
    const { isRepo, refs } = listed.value;
    const branch =
      refs.find((ref) => ref.isDefault)?.name ??
      refs.find((ref) => !ref.isRemote && ref.current)?.name;
    return !isRepo || branch === undefined
      ? failure(`${project.title} has no Git branch to copy. Start without a worktree.`)
      : { baseBranch: branch, fromOrigin: settings.newWorktreesStartFromOrigin };
  };
  const source = worktree ? await worktreeSource() : null;
  if (source !== null && "ok" in source) return source;

  const ref = { environmentId, threadId: ThreadId.make(crypto.randomUUID()) };
  const sent = await sender.send({
    ref,
    text,
    delivery: "send",
    modelSelection: selection,
    runtimeMode: settings.defaultRuntimeMode,
    interactionMode: "default",
    attachments,
    draftKey,
    sourcePlan: null,
    start: {
      projectId,
      title: (text.trim().split("\n")[0] || attachments[0]?.name || "New thread").slice(
        0,
        TITLE_LENGTH,
      ),
      worktree: source && { projectCwd: project.workspaceRoot, ...source },
    },
  });
  return sent.ok ? { ...sent, ref } : sent;
}
