/** Usage: how much of each subscription is left, and what the agents used on all machines. */
import type { UsagePeriod, UsageState } from "../../client/areas/usage/types.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { age } from "../format.ts";
import { createReader } from "../reader.ts";
import type { App, HintEntry, Page } from "../types.ts";
import {
  clearPrice,
  type Fetched,
  fetchPrices,
  openPrice,
  ownPrices,
  priceWords,
} from "./prices.ts";
import { createProvidersPage } from "../providers/page.ts";
import { brokenSources } from "../providers/services.ts";
import { type About, PERIODS, type Piece, PRICES, usagePieces } from "./parts.ts";

/** The day changes and limits run out while nothing else happens. */
const MINUTE = 60_000;

export interface UsagePage extends Page {
  readonly about: () => About | null;
  readonly pickPeriod: () => void;
  readonly refresh: () => void;
  readonly open: () => void;
  /** The marked model has a price somebody set. */
  readonly hasOwnPrice: () => boolean;
  readonly clearPrice: () => void;
  readonly fetchPrices: () => void;
  readonly goToPrices: () => void;
}

export function createUsagePage(app: App, start?: "prices"): UsagePage {
  const usage = app.client.usage(7);
  let fetched: Fetched | null = null;
  let drawn: {
    readonly of: UsageState;
    readonly minute: number;
    /** What was set and fetched, as one word. */
    readonly costs: string;
    readonly pieces: ReadonlyArray<Piece>;
  } | null = null;
  const stop = usage.subscribe(() => app.redraw("data"));

  const pieces = () => {
    const of = usage.get();
    const now = app.clock.now();
    const minute = Math.floor(now / MINUTE);
    const own = ownPrices(app);
    const sources = brokenSources(app);
    const { limits } = app.settings();
    const costs = JSON.stringify([[...own.values()], fetched, sources, limits]);
    if (drawn?.of !== of || drawn.minute !== minute || drawn.costs !== costs)
      drawn = {
        of,
        minute,
        costs,
        pieces: usagePieces(of, now, { own, fetched, sources, limits }),
      };
    return drawn.pieces;
  };
  const enterWords = (now: About | null) => {
    if (now?.kind === "question") return "answer";
    if (now?.kind === "model") return "price";
    if (now?.kind === "prices") return "fetch prices";
    if (now?.kind === "source") return "go to it";
    return now?.kind === "account" && now.account.resets.length > 0 ? "use a reset" : null;
  };
  /** The costs are counted again with the new prices. */
  const recount = () => void usage.refresh();
  const newest = () =>
    void fetchPrices(app).then((next) => {
      if (next === null) return;
      fetched = next;
      recount();
    });
  const no = { key: "n", label: "Not now", run: () => {} };

  const open = () => {
    const now = about();
    if (now?.kind === "model")
      openPrice(
        app,
        now.model,
        () => usage.get().models.map(({ name }) => name),
        usage.get().models.some(({ name, cost }) => name === now.model && cost !== null) &&
          ownPrices(app).get(now.model) === undefined,
        recount,
      );
    if (now?.kind === "prices") newest();
    if (now?.kind === "source") app.push(createProvidersPage(app, now.source.key));
    if (now?.kind === "question") {
      const { id, name, machine, explanation } = now.question;
      const answer = (allow: boolean) =>
        app.act(() => usage.answer(id, allow), {
          say: allow
            ? `${name} is counted.`
            : `${name} is left out. “Show in Usage” in its settings changes that.`,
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

  const { about, body, moves, goTo } = createReader(app, {
    pieces,
    enter: () => open(),
    copied: "Usage",
    start: start && PRICES,
  });

  const page: UsagePage = {
    key: "usage",
    about,
    open,
    goToPrices: () => goTo(PRICES),
    hasOwnPrice: () => {
      const now = about();
      return now?.kind === "model" && ownPrices(app).has(now.model);
    },
    clearPrice: () => {
      const now = about();
      if (now?.kind === "model") clearPrice(app, now.model, recount);
    },
    fetchPrices: newest,
    title: () => ({ text: "Usage", where: PERIODS[usage.get().days], always: true }),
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
        ...(page.hasOwnPrice() ? ["usage.price.clear"] : []),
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
    body,
    moves,
    foot: () => {
      const now = about();
      if (now?.kind === "source") return [inked(now.source.problem, "woke")];
      if (now?.kind === "prices")
        return [quiet("Enter gets the newest. They change what is shown, never what is paid.")];
      if (now?.kind === "model") {
        const own = ownPrices(app).get(now.model);
        const counted = usage.get().models.find(({ name }) => name === now.model);
        if (own)
          return [
            { text: `Yours: ${priceWords(own)}. It holds in every app.` },
            quiet("  x: as usual"),
          ];
        return [
          quiet(counted?.cost === null ? "Enter sets what it costs." : "Enter sets another price."),
        ];
      }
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
    close: () => {
      stop();
      usage.close();
    },
  };
  return page;
}
