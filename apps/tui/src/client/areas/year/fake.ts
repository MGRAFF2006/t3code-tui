import type { WrappedReport } from "@t3tools/shared/wrappedReport";
import { createSignal } from "../../signal.ts";
import type { YearArea, YearState } from "./types.ts";

const HOUR = 3_600_000;
const opus = { name: "Claude Opus 5.5", family: "claude" } as const;
const sol = { name: "GPT-6.2 Sol", family: "codex" } as const;
const MONTHS = [12, 31, 58, 44, 73, 90, 61, 38, 84, 112, 97, 40];

const report = (thread: string): WrappedReport => ({
  year: 2026,
  comparedFrom: "2026-11-24",
  comparedTo: "2026-12-21",
  unit: "month",
  since: "2026-01-12",
  prompts: 4_812,
  settledThreads: 391,
  daily: [],
  mainModel: {
    days: [],
    ranking: [
      { model: opus, days: 142 },
      { model: sol, days: 61 },
    ],
  },
  handoffs: [{ from: opus, to: sol, tasks: 214 }],
  promptsPerDay: {
    bars: MONTHS.map((value, index) => ({
      start: `2026-${String(index + 1).padStart(2, "0")}-01`,
      value: index === 7 ? null : value,
    })),
    peak: 9,
    latest: 11,
    changedFrom: 0,
  },
  hours: {
    prompts: [
      9, 4, 1, 0, 0, 0, 2, 20, 61, 90, 120, 98, 40, 77, 110, 131, 128, 90, 52, 60, 88, 96, 70, 31,
    ],
    busiest: 15,
    quiet: { from: 2, length: 5 },
  },
  peakAgents: 11,
  peak: { at: Date.parse("2026-10-14T13:20:00Z"), spans: [] },
  rankings: [{ stat: "agentsAtOnce", value: 11, typical: 2, topPercent: 3 }],
  longestThread: { threadId: thread, prompts: 163, days: [] },
  away: {
    startedAt: Date.parse("2026-09-03T21:10:00Z"),
    endedAt: Date.parse("2026-09-03T21:10:00Z") + 9 * HOUR,
    agentHours: 21.4,
    spans: [],
  },
  workday: { day: "2026-10-14", agentHours: 38.2, threads: [] },
  launches: [
    {
      model: opus,
      launchedAt: Date.parse("2026-11-20T17:00:00Z"),
      triedAt: Date.parse("2026-11-20T19:30:00Z"),
    },
  ],
  spend: {
    since: "2026-02-01",
    until: "2026-12-21",
    totalUsd: 3_184.2,
    models: [
      { model: opus, usd: 2_410 },
      { model: sol, usd: 702 },
    ],
    restUsd: 72.2,
    recentUsd: 410,
    peakDay: { day: "2026-10-14", usd: 96.4 },
  },
  title: "airTrafficController",
});

/** A busy year on two machines, one of which is away. `thread`: the one with the most messages. */
export function fakeYear(thread: () => string): YearArea {
  return {
    year: () => {
      const state = createSignal<YearState>({
        loading: false,
        report: report(thread()),
        missing: [{ machine: "laptop", why: "It is not connected." }],
        unasked: 1,
      });
      return { get: state.get, subscribe: state.subscribe, close: () => {} };
    },
  };
}
