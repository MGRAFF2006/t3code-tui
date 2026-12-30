import type { FakeEntry } from "../../fake-data.ts";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { ThreadRef } from "../../types.ts";
import { type PatchFile, splitPatch } from "./patch.ts";
import type { DiffArea, DiffSource, DiffState } from "./types.ts";

export const WORKING_PATCH = `diff --git a/src/timer/timer.ts b/src/timer/timer.ts
index 3f1a2b4..9c0d1e2 100644
--- a/src/timer/timer.ts
+++ b/src/timer/timer.ts
@@ -12,9 +12,10 @@ export function start(timer: Timer, now: number) {
   timer.pausedAt = null;
-  timer.interval = setInterval(tick, 1000);
+  timer.deadline = now + timer.left;
+  schedule(timer.deadline);
 }
 
 export function remaining(timer: Timer, now: number) {
-  return timer.left;
+  return timer.pausedAt === null ? timer.deadline - now : timer.deadline - timer.pausedAt;
 }
diff --git a/docs/Zeitmessung.md b/docs/Zeitmessung.md
new file mode 100644
index 0000000..5d2c1aa
--- /dev/null
+++ b/docs/Zeitmessung.md
@@ -0,0 +1,3 @@
+# Zeitmessung
+
+Der Timer speichert das Ende, nicht den Rest.
diff --git a/src/timer/interval.ts b/src/timer/interval.ts
deleted file mode 100644
index 77aa001..0000000
--- a/src/timer/interval.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-export const TICK = 1000;
-export const start = () => setInterval(() => {}, TICK);
diff --git a/src/timer/zeit.ts b/src/timer/clock.ts
similarity index 100%
rename from src/timer/zeit.ts
rename to src/timer/clock.ts
`;
const NOW = Date.parse("2026-12-29T18:40:00.000Z");

/** The turn's file edits as T3 would diff them. */
function edits({ thread }: FakeEntry, source: DiffSource): ReadonlyArray<PatchFile> {
  const marked = (sign: string, text: string) =>
    text
      .split("\n")
      .map((line) => `${sign}${line}`)
      .join("\n");
  return splitPatch(
    thread.projection.turnItems
      .flatMap((item) =>
        item.type === "file_change" && (source.kind !== "turn" || item.runId === source.runId)
          ? [
              `diff --git a/${item.fileName} b/${item.fileName}\n--- a/${item.fileName}\n+++ b/${item.fileName}\n@@ -1 +1 @@\n${marked("-", item.oldStr ?? "")}\n${marked("+", item.newStr ?? "")}\n`,
            ]
          : [],
      )
      .join(""),
  );
}

export const fakeDiffs = (
  simulation: Simulation,
  find: (ref: ThreadRef) => FakeEntry | undefined,
): DiffArea => ({
  diff: (ref, source) => {
    const state = createSignal<DiffState>({
      source,
      files: [],
      base: null,
      loading: true,
      truncated: false,
      problem: null,
    });
    let patches: ReadonlyArray<PatchFile> = [];
    let closed = false;
    const load = async () => {
      state.set({ ...state.get(), loading: true });
      const loaded = await simulation.act("diffs.open", ref.environmentId, () => {
        const entry = find(ref);
        if (!entry) return fail("This thread was deleted.");
        return source.kind === "turn" || source.kind === "thread"
          ? edits(entry, source)
          : splitPatch(WORKING_PATCH);
      });
      if (closed) return;
      if ("ok" in loaded)
        return state.set({ ...state.get(), loading: false, problem: loaded.message });
      patches = loaded;
      state.set({
        source,
        files: patches.map(({ text: _text, ...file }) => ({
          ...file,
          id: file.path,
          repository: null,
        })),
        base: source.kind === "branch" ? (source.base ?? "main") : null,
        loading: false,
        truncated: false,
        problem: null,
      });
    };
    void load();
    return {
      get: state.get,
      subscribe: state.subscribe,
      patch: (id) =>
        simulation.act("diffs.patch", ref.environmentId, () => {
          const file = patches.find((patch) => patch.path === id);
          return file
            ? { ok: true as const, text: file.text }
            : fail("This file is not in the diff any more.");
        }),
      refresh: () => void load(),
      close: () => {
        closed = true;
      },
    };
  },
  commits: ({ environmentId }) =>
    simulation.act("diffs.commits", environmentId, () => ({
      ok: true as const,
      commits: [
        { sha: "9c0d1e2f", subject: "fix(timer): keep the exact rest", committedAt: NOW },
        { sha: "3f1a2b4c", subject: "test(timer): pause twelve times", committedAt: NOW - 900_000 },
      ],
    })),
});
