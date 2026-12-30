/** Usage: how much of each subscription is left, and what the agents used on all machines. */
import type { UsagePeriod, UsageState } from "../../client/areas/usage/types.ts";
import {
  AT_START,
  drawReading,
  jump,
  markedIndex,
  type Measured,
  measureParts,
  type ReadingState,
  scrollBy,
  scrollTo,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "../../ui/blocks/reading.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { age } from "../format.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { type About, PERIODS, type Piece, usagePieces } from "./parts.ts";

const WIDTH = 80;
/** The day changes and limits run out while nothing else happens. */
const MINUTE = 60_000;

export interface UsagePage extends Page {
  readonly about: () => About | null;
  readonly pickPeriod: () => void;
  readonly refresh: () => void;
  readonly open: () => void;
}

export function createUsagePage(app: App): UsagePage {
  const usage = app.client.usage(7);
  let state: ReadingState = AT_START;
  let all: Measured = measureParts([], WIDTH, 1);
  let drawn: {
    readonly of: UsageState;
    readonly minute: number;
    readonly pieces: ReadonlyArray<Piece>;
  } | null = null;
  const stop = usage.subscribe(() => app.redraw("data"));

  const pieces = () => {
    const of = usage.get();
    const now = app.clock.now();
    const minute = Math.floor(now / MINUTE);
    if (drawn?.of !== of || drawn.minute !== minute)
      drawn = { of, minute, pieces: usagePieces(of, now) };
    return drawn.pieces;
  };
  const set = (next: ReadingState) => {
    // The end is a place like any other: numbers that come in must not move what somebody reads.
    state = next.follow ? { ...scrollTo(next, all, topOf(next, all)), follow: false } : next;
    app.redraw();
  };
  const about = (): About | null => {
    const key = state.mark ?? all.parts[markedIndex(state, all)]?.block.key;
    return pieces().find(({ part }) => part.block.key === key)?.about ?? null;
  };
  const enterWords = (now: About | null) => {
    if (now?.kind === "question") return "answer";
    return now?.kind === "account" && now.account.resets.length > 0 ? "use a reset" : null;
  };
  const no = { key: "n", label: "Not now", run: () => {} };

  const open = () => {
    const now = about();
    if (now?.kind === "question") {
      const { id, name, machine, explanation } = now.question;
      const answer = (allow: boolean) =>
        app.act(() => usage.answer(id, allow), {
          say: allow ? `${name} is counted.` : `${name} is left out.`,
        });
      app.open({
        kind: "choose",
        title: `May T3 Code read what ${name} wrote on ${machine}?`,
        ...(explanation !== null && { text: explanation }),
        answers: [
          { key: "y", label: "Yes", run: () => answer(true) },
          { key: "n", label: "No, leave it out", run: () => answer(false) },
        ],
      });
    } else if (now?.kind === "account") {
      const { account } = now;
      const [first, ...others] = account.resets;
      if (!first) return;
      const ask = (reset: typeof first) =>
        app.open({
          kind: "choose",
          title: `Use a saved reset of ${account.name}?`,
          text: reset.question,
          answers: [
            {
              key: "y",
              label: "Use it",
              run: () => {
                void app
                  .busy("Using the reset", usage.useReset(account.id, reset.id))
                  .then(({ ok, message }) => (ok ? app.say(message) : app.fail(message)));
              },
            },
            no,
          ],
        });
      if (others.length === 0) ask(first);
      else
        app.open({
          kind: "choose",
          title: `Saved resets of ${account.name}`,
          answers: account.resets.slice(0, 9).map((reset, index) => ({
            key: String(index + 1),
            label: reset.summary,
            run: () => ask(reset),
          })),
        });
    }
  };

  return {
    key: "usage",
    about,
    open,
    title: () => ({ text: "Usage", where: PERIODS[usage.get().days] }),
    places: () => ["usage", "read"],
    marked: () => {
      const now = about();
      return now === null ? ["usage"] : [`usage-${now.kind}`, "usage"];
    },
    pickPeriod: () =>
      app.open({
        kind: "choose",
        title: "Usage of",
        answers: ([1, 7, 30, 90] satisfies ReadonlyArray<UsagePeriod>).map((days, index) => ({
          key: String(index + 1),
          label: PERIODS[days],
          ...(days === usage.get().days && { note: "now" }),
          run: () => {
            usage.period(days);
            app.redraw();
          },
        })),
      }),
    refresh: () => app.act(() => usage.refresh(), { say: "Counted again." }),
    hints: (): ReadonlyArray<HintEntry> => {
      const words = enterWords(about());
      return [
        "page.step",
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        "usage.period",
        "page.jump",
        "page.back",
      ];
    },
    status: () => {
      const { loading, refreshing } = usage.get();
      return {
        left: [],
        right: loading || refreshing ? [quiet(loading ? "Counting" : "Counting again")] : [],
      };
    },
    body: (surface, view) => {
      const { width, height } = surface;
      const parts = pieces().map(({ part }) => part);
      all = measureParts(parts, width, height);
      if (state.mark === null) state = { ...toStart(state, all), follow: false };
      else if (!parts.some(({ block }) => block.key === state.mark))
        state = { ...state, mark: all.parts[markedIndex(state, all)]?.block.key ?? null };
      return drawReading(surface, state, all, {
        focused: view.active,
        align: "top",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark: (key) => {
          app.focusPage();
          const isSame = state.mark === key;
          set({ ...state, mark: key });
          if (isSame) open();
        },
      });
    },
    foot: () => {
      const now = about();
      if (now?.kind !== "account") return [];
      const { plan, machines, source, checkedAt } = now.account;
      const read = age(Date.parse(checkedAt), app.clock.now());
      return [
        quiet(
          [
            ...(plan === null ? [] : [plan]),
            ...(machines.length === 0 ? [] : [`on ${machines.join(", ")}`]),
            ...(source === null ? [] : [`from ${source}`]),
            read === "now" ? "read just now" : `read ${read} ago`,
          ].join(", "),
        ),
      ];
    },
    moves: {
      step: (by) => set(step(state, all, by)),
      turn: (by) => set(turnPage(state, all, by)),
      edge: (to) => set(to === "start" ? toStart(state, all) : toEnd(state, all)),
      jump: (by) => set(jump(state, all, by)),
      enter: open,
      copy: () => {
        const part = all.parts[markedIndex(state, all)];
        if (!part) return;
        const lines = part.block.lines(WIDTH).map(({ spans, right = [] }) =>
          [...spans, ...right]
            .map((span) => span.text)
            .join("")
            .trim(),
        );
        app.copy(lines.join("\n"), "Usage");
      },
    },
    close: () => {
      stop();
      usage.close();
    },
  };
}
