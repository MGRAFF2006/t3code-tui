/** What belongs to a thread but is not part of its conversation. Pure except for the parent's title. */
import { sideThreadKindOf } from "@t3tools/client-runtime/side-thread";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  deriveThreadPendingBackgroundTasks,
  presentPendingBackgroundWork,
} from "@t3tools/client-runtime/state/thread-execution";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ThreadServices } from "./thread.ts";
import type { BackgroundWork, ParentThread, ThreadRef } from "./types.ts";

const NOTHING: ReadonlyArray<BackgroundWork> = [];

export function backgroundOf(
  projection: OrchestrationV2ThreadProjection | null,
  shell: EnvironmentThreadShell | null,
  environmentId: EnvironmentId,
): ReadonlyArray<BackgroundWork> {
  const work = presentPendingBackgroundWork(deriveThreadPendingBackgroundTasks(projection, shell));
  return (
    work?.items.map(({ taskId, label, needsUserAction, childThreadId }) => ({
      id: taskId,
      label,
      needsYou: needsUserAction,
      thread: childThreadId ? { environmentId, threadId: childThreadId } : null,
    })) ?? NOTHING
  );
}

export function parentOf(
  { atoms, registry }: ThreadServices,
  { environmentId }: ThreadRef,
  thread: Parameters<typeof sideThreadKindOf>[0],
): ParentThread | null {
  const kind = sideThreadKindOf(thread);
  const parentId = thread?.lineage.parentThreadId;
  if (kind === null || !parentId) return null;
  const ref = { environmentId, threadId: parentId };
  return {
    ref,
    title: registry.get(atoms.threadShells.threadShellAtom(ref))?.title ?? "",
    kind: kind === "side-chat" ? "side chat" : "subagent",
    readOnly: kind === "provider-subagent",
  };
}
