/** What the parts of `probe.ts` share. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-console -- a plain script
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Workspace } from "./areas/projects/types.ts";
import type { Entry, EntryKind, OpenThread, Signal, T3Client, ThreadHandle } from "./types.ts";

const startedAt = performance.now();
export const at = () => `${((performance.now() - startedAt) / 1000).toFixed(1)}s`.padStart(6);
let failed = 0;
export const failures = () => failed;
export const report = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) failed += 1;
  console.log(
    `${at()} ${ok ? "ok  " : "FAIL"} ${name}`,
    typeof detail === "string" ? detail : JSON.stringify(detail),
  );
};
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function until<A>(
  source: Signal<A>,
  wanted: (value: A) => boolean,
  ms = 20_000,
): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (value: boolean) => {
      clearTimeout(limit);
      stop();
      resolve(value);
    };
    const limit = setTimeout(() => finish(false), ms);
    const stop = source.subscribe(() => {
      if (wanted(source.get())) finish(true);
    });
    if (wanted(source.get())) finish(true);
  });
}

export const ofKind = <Kind extends EntryKind>(thread: OpenThread, kind: Kind) =>
  thread.entries.filter((entry): entry is Extract<Entry, { kind: Kind }> => entry.kind === kind);
export const messages = (thread: OpenThread, text: string) =>
  ofKind(thread, "message").filter((entry) => entry.text === text).length;
export const replies = (thread: OpenThread) =>
  ofKind(thread, "message").filter((entry) => entry.from === "agent");
export const replay = (model: string) => ({
  instanceId: ProviderInstanceId.make("devReplay"),
  model,
});

export async function start(
  client: T3Client,
  model: string,
  text: string,
  workspace: Workspace = { kind: "project" },
): Promise<ThreadHandle> {
  const project = client.overview.get().projects[0]!;
  const started = await client.startThread({
    environmentId: project.environmentId,
    projectId: project.id,
    text,
    model: replay(model),
    workspace,
  });
  if (!started.ok) throw new Error(started.message);
  return client.open(started.ref);
}

/** A thread that asks before it acts, stopped at its first approval. */
export async function waitingForApproval(client: T3Client): Promise<ThreadHandle> {
  const thread = await start(client, "multi-turn", "Prepare the approval.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  await thread.setRuntimeMode("approval-required");
  await thread.setModel(replay("approval"));
  await until(thread, (value) => value.settings.runtimeMode === "approval-required");
  await thread.send("Write the file.", "send");
  await until(
    thread,
    ({ requests: [request] }) => request?.kind === "approval" && !request.loading,
  );
  return thread;
}
