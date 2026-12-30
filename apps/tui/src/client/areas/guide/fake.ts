// oxlint-disable effecttsgo/global-timers -- a plain fake outside any Effect runtime
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import { WORKING_PATCH } from "../diffs/fake.ts";
import { splitPatch } from "../diffs/patch.ts";
import type { Guide, GuideArea, ReviewGuideState } from "./types.ts";

const HOUR = 3_600_000;
/** How long the fake's agent reads the change. */
const WRITES_MS = 400;

const guide = (at: number, stale: boolean): Guide => ({
  headSha: stale ? "3f1a2b4c5d6e" : "9c0d1e2f3a4b",
  at,
  modelLabel: "Claude Opus 5.5",
  stale,
  stops: [
    {
      title: "Why the clock drifted",
      summary:
        "Every pause threw away the rest of a second, because the interval began again. After twelve pauses the bout was **4 s** too long.",
      attention: null,
      excerpts: [],
      files: [],
      notes: [],
      questions: ["Which bouts of last season were long enough to notice?"],
    },
    {
      title: "The end instead of the rest",
      summary: "`start` stores when the bout ends. What is left follows from that and from now.",
      attention: {
        kind: "contract",
        note: "Everybody who reads `timer.left` has to call `remaining` now. Is that acceptable for the display on the second screen?",
      },
      excerpts: [
        {
          path: "src/timer/timer.ts",
          side: "new",
          start: 13,
          end: 14,
          caption: "The deadline is set once per start",
        },
        {
          path: "src/timer/interval.ts",
          side: "old",
          start: 1,
          end: 2,
          caption: "The interval that is gone",
        },
      ],
      files: [
        { path: "src/timer/timer.ts", note: null },
        { path: "src/timer/interval.ts", note: "Nothing used it any more" },
      ],
      notes: [
        {
          mark: "A",
          path: "src/timer/timer.ts",
          line: 13,
          title: "Which clock is this?",
          text: "`now` comes from the caller. A wall clock can jump, a monotonic one cannot.",
        },
      ],
      questions: ["What happens when the machine sleeps during a bout?"],
    },
    {
      title: "Zeitmessung in words",
      summary: "One page says how time is kept, so the next person does not bring the rest back.",
      attention: null,
      excerpts: [],
      files: [
        { path: "docs/Zeitmessung.md", note: "New" },
        { path: "src/timer/clock.ts", note: "Only renamed" },
      ],
      notes: [],
      questions: [],
    },
  ],
});

/** One pull request with a guide from before the last push, one whose first try failed, and the others without. */
export function fakeGuides(simulation: Simulation, now: number): GuideArea {
  const known = new Map<string, Source<ReviewGuideState>>();
  const start = (number: number): ReviewGuideState => ({
    loading: false,
    problem: null,
    unavailable: null,
    guide: number === 41 ? guide(now - 3 * HOUR, true) : null,
    writingSince: null,
    failed: number === 38 ? "The model answered without a guide." : null,
    canWrite: true,
  });
  return {
    reviewGuide: (ref) => {
      const key = `${ref.environmentId}:${ref.host}/${ref.repository}#${ref.number}`;
      const state = known.get(key) ?? createSignal(start(ref.number));
      known.set(key, state);
      return {
        get: state.get,
        subscribe: state.subscribe,
        write: () =>
          simulation.act("guide.write", ref.environmentId, () => {
            if (state.get().writingSince !== null) return { ok: true as const };
            state.set({ ...state.get(), writingSince: now, failed: null });
            // It goes on when nobody looks, as the real one does.
            setTimeout(
              () => state.set({ ...state.get(), writingSince: null, guide: guide(now, false) }),
              WRITES_MS,
            );
            return { ok: true as const };
          }),
        excerpt: (stop, excerpt) =>
          simulation.act("guide.excerpt", ref.environmentId, () => {
            const wanted = state.get().guide?.stops[stop]?.excerpts[excerpt];
            const file = splitPatch(WORKING_PATCH).find(({ path }) => path === wanted?.path);
            return file
              ? { ok: true as const, text: file.text }
              : fail("These lines are not in the diff any more.");
          }),
        refresh: () => {},
        close: () => {},
      };
    },
  };
}
