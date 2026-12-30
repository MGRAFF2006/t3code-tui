// oxlint-disable effecttsgo/global-date -- a plain fake outside any Effect runtime
import type { Simulation } from "../../fake-simulate.ts";
import { fail } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { Host } from "../../types.ts";
import type { AccountLimits, UsageArea, UsagePeriod, UsageState } from "./types.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;

const limits = (now: number, machines: ReadonlyArray<string>): ReadonlyArray<AccountLimits> => {
  const at = (ms: number) => new Date(now + ms).toISOString();
  const window = (
    id: string,
    label: string,
    used: number,
    resets: number,
    evenLeft: number,
    pace: "ahead" | "on" | "under",
  ) => ({ id, label, used, left: 100 - used, resetsAt: at(resets), evenLeft, pace });
  const account = {
    email: "someone@example.com",
    machines,
    source: null,
    checkedAt: at(-60_000),
  };
  return [
    {
      ...account,
      id: "claude",
      driver: "claudeAgent",
      name: "Claude",
      plan: "Max 20x",
      windows: [
        window("session", "Session", 62, 2 * HOUR + 300_000, 42, "on"),
        window("weekly", "Weekly", 81, 3 * DAY, 43, "ahead"),
        window("weekly-opus", "Opus weekly", 24, 3 * DAY, 43, "under"),
      ],
      resets: [],
    },
    {
      ...account,
      id: "codex",
      driver: "codex",
      name: "Codex",
      plan: "Pro",
      windows: [
        window("primary", "Session", 100, 40 * 60_000, 13, "ahead"),
        window("secondary", "Weekly", 55, 4 * DAY, 57, "ahead"),
      ],
      resets: [
        {
          id: "next",
          summary: "1 reset credit banked · next expires in 12d 0h",
          question:
            "This redeems one credit on your account and clears the current rate-limit windows. It cannot be undone.",
          available: 1,
        },
      ],
    },
  ];
};

/** The same every time: a wave with free weekends. */
function counted(
  days: UsagePeriod,
  now: number,
): Pick<UsageState, "total" | "agents" | "models" | "timeline"> {
  const slots = days === 1 ? 24 : days;
  const step = days === 1 ? HOUR : DAY;
  const timeline = Array.from({ length: slots }, (_, index) => {
    const time = new Date(now - (slots - 1 - index) * step);
    const quiet = days === 1 ? time.getUTCHours() < 7 : time.getUTCDay() % 6 === 0;
    const tokens = quiet ? 0 : (((index * 7) % 11) + 2) * (days === 1 ? 400_000 : 6_000_000);
    return {
      at:
        days === 1
          ? `${time.toISOString().slice(0, 13)}:00:00.000Z`
          : time.toISOString().slice(0, 10),
      tokens,
      cost: tokens / 1_500_000,
    };
  });
  const tokens = timeline.reduce((sum, slot) => sum + slot.tokens, 0);
  const row = (id: string, name: string, share: number) => ({
    id,
    name,
    share,
    tokens: Math.round(tokens * share),
    cost: (tokens * share) / 1_500_000,
  });
  return {
    total: {
      tokens,
      cost: tokens / 1_500_000,
      input: Math.round(tokens * 0.06),
      cached: Math.round(tokens * 0.86),
      cacheWritten: Math.round(tokens * 0.05),
      output: Math.round(tokens * 0.03),
      thinking: Math.round(tokens * 0.01),
      sessions: days * 9,
      partlyUnpriced: true,
    },
    agents: [
      row("claude", "Claude", 0.7),
      row("codex", "Codex", 0.28),
      { ...row("pi", "Pi", 0.02), cost: null },
    ],
    models: [
      { ...row("claude:claude-opus-5-5", "claude-opus-5-5", 0.5), agent: "Claude" },
      { ...row("codex:gpt-6", "gpt-6", 0.28), agent: "Codex" },
      { ...row("claude:claude-haiku-5-5", "claude-haiku-5-5", 0.2), agent: "Claude" },
      { ...row("pi:local", "local", 0.02), agent: "Pi", cost: null },
    ],
    timeline,
  };
}

/** `failNext("usage.refresh", …)` breaks a refresh; machines that are not connected are listed as missing. */
export const fakeUsage = (
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
  now: number,
): UsageArea => ({
  usage: (first, environmentIds) => {
    const wanted = hosts().filter(
      ({ environmentId }) => environmentIds?.includes(environmentId) ?? true,
    );
    const away = (host: Host) =>
      simulation.lost.has(host.environmentId) || host.phase !== "connected";
    const names = wanted.filter((host) => !away(host)).map(({ label }) => label);
    const state = createSignal<UsageState>({
      loading: false,
      refreshing: false,
      days: first,
      limits: limits(now, names),
      limitNotes: ["Cursor: Could not read limits."],
      ...counted(first, now),
      problems: wanted
        .filter(away)
        .map(({ label }) => ({ machine: label, message: "This environment is not connected." })),
      questions: [
        {
          id: "opencode",
          name: "OpenCode",
          machine: names[0] ?? "",
          explanation: "Counts its usage history, and uses its Go key to check limits.",
        },
      ],
    });
    const machine = wanted[0]?.environmentId ?? null;
    return {
      get: state.get,
      subscribe: state.subscribe,
      period: (days) => state.set({ ...state.get(), days, ...counted(days, now) }),
      refresh: async () => {
        state.set({ ...state.get(), refreshing: true });
        const result = await simulation.act("usage.refresh", machine, () => ({
          ok: true as const,
        }));
        state.set({ ...state.get(), refreshing: false });
        return result;
      },
      useReset: (accountId, resetId) =>
        simulation.act("usage.useReset", machine, () => {
          const account = state.get().limits.find(({ id }) => id === accountId);
          if (!account?.resets.some(({ id }) => id === resetId))
            return fail("This reset is not there any more.");
          state.set({
            ...state.get(),
            limits: state.get().limits.map((one) =>
              one === account
                ? {
                    ...one,
                    resets: [],
                    windows: one.windows.map((window) => ({ ...window, used: 0, left: 100 })),
                  }
                : one,
            ),
          });
          return { ok: true as const, message: "Reset applied. Your windows have cleared." };
        }),
      answer: (questionId) =>
        simulation.act("usage.answer", machine, () => {
          state.set({
            ...state.get(),
            questions: state.get().questions.filter(({ id }) => id !== questionId),
          });
          return { ok: true as const };
        }),
      close: () => {},
    };
  },
});
