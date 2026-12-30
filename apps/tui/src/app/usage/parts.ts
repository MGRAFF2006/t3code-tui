/** What stands on the usage page: limits first, then what was counted. */
import { formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import type { OwnPrice } from "../../client/areas/prices/types.ts";
import type {
  AccountLimits,
  LimitWindow,
  UsageAmount,
  UsagePeriod,
  UsageQuestion,
  UsageState,
} from "../../client/areas/usage/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, inked, padded, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import type { Line, Span } from "../../ui/types.ts";
import { block, row } from "../conversation/rows.ts";
import type { Piece as ReaderPiece } from "../reader.ts";
import { age, clockTime, clockWidth, count, moment } from "../format.ts";
import { type Fetched, priceWords } from "./prices.ts";

export const PERIODS: Readonly<Record<UsagePeriod, string>> = {
  1: "Last 24 hours",
  7: "Last 7 days",
  30: "Last 30 days",
  90: "Last 90 days",
};

export type About =
  | { readonly kind: "account"; readonly account: AccountLimits }
  | { readonly kind: "question"; readonly question: UsageQuestion }
  | { readonly kind: "model"; readonly model: string }
  | { readonly kind: "prices" }
  | { readonly kind: "source"; readonly source: BrokenSource }
  | { readonly kind: "text" };
/** A usage source that could not be read. */
export interface BrokenSource {
  /** Its row in Providers. */
  readonly key: string;
  readonly name: string;
  readonly problem: string;
}
export type Piece = ReaderPiece<About>;

/** What is known of the prices, beside what was counted. */
export interface Costs {
  readonly own: ReadonlyMap<string, OwnPrice>;
  readonly fetched: Fetched | null;
}
export interface Beside extends Costs {
  readonly limits: "used" | "left";
  readonly sources: ReadonlyArray<BrokenSource>;
}

const TEXT: About = { kind: "text" };
const NEARLY = 80;
const WIDE = 70;

const tokens = (value: number) => formatTokens(value, "en-US");
const cost = (value: number | null) => (value === null ? "no price" : formatUsd(value, "en-US"));
/** What is not nothing never reads 0 %. */
const percent = (share: number) => {
  const value = Math.round(share * 100);
  return value === 0 && share > 0 ? "<1 %" : `${value} %`;
};

function limitLine(
  name: string,
  limit: LimitWindow,
  width: number,
  now: number,
  shows: "used" | "left",
): Line {
  const { used, resetsAt, pace } = limit;
  const isUp = used >= 100;
  const share = Math.floor(used);
  const amount = isUp ? "used up" : shows === "used" ? `${share} %` : `${100 - share} % left`;
  const ink = isUp ? "failed" : used >= NEARLY ? "woke" : null;
  const resets = resetsAt === null ? "" : `resets ${moment(Date.parse(resetsAt), now)}`;
  // A clock needs less room than a day, and the percentages should still stand under each other.
  const day = width >= WIDE ? "resets Wednesday " : "resets 2027-01-14 ";
  const column = day.length + clockWidth();
  const amounts = shows === "used" ? 7 : 9;
  const room = width - 6 - 3 - amounts - column;
  const early = "faster than the time   ";
  const hasRoom = measure(name) + measure(early) + 2 <= room;
  const right: ReadonlyArray<Span> = [
    quiet(pace === "ahead" && !isUp && hasRoom ? early : ""),
    ink === null ? { text: amount.padStart(amounts) } : inked(amount.padStart(amounts), ink),
    quiet(`   ${padded(resets, column)}`),
  ];
  return row(isUp ? icon("limited") : null, [{ text: shorten(name, Math.max(8, room)) }], right);
}

/** Two accounts of one agent are told apart by their address. */
export const accountName = (account: AccountLimits, all: ReadonlyArray<AccountLimits>) =>
  account.email !== null && all.filter(({ name }) => name === account.name).length > 1
    ? `${account.name} ${account.email}`
    : account.name;

const nameWidth = (width: number) => Math.max(12, width - 3 - 7 - 10 - 12 - 2);
const amountsRow = (
  name: string,
  note: string,
  share: number | null,
  amount: UsageAmount,
  width: number,
  /** Somebody set this price. */
  isOwn = false,
): Line => {
  const room = nameWidth(width);
  const short = shorten(name, room);
  const hasNote = note !== "" && measure(short) + measure(note) + 2 <= room;
  const right = `${(share === null ? "" : percent(share)).padStart(7)}${tokens(amount.tokens).padStart(10)}`;
  const price = cost(amount.cost).padStart(12);
  return row(
    null,
    [{ text: short }, ...(hasNote ? [quiet(`  ${note}`)] : [])],
    [{ text: right }, isOwn ? bold(price) : { text: price }],
  );
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dayRows(state: UsageState, width: number): ReadonlyArray<Line> {
  const most = Math.max(1, ...state.timeline.map((slot) => slot.tokens));
  const bars = Math.min(40, width - 3 - 16 - 10 - 12 - 3);
  return state.timeline.toReversed().map((slot) => {
    const at = Date.parse(slot.at);
    // oxlint-disable-next-line effecttsgo/global-date -- a calendar day, its weekday is the same everywhere
    const weekday = WEEKDAYS[new Date(at).getUTCDay()];
    const name = state.days === 1 ? clockTime(at) : `${weekday} ${slot.at}`;
    if (slot.tokens === 0) return row(null, [quiet(name)]);
    const bar = bars < 8 ? "" : "─".repeat(Math.max(1, Math.round((slot.tokens / most) * bars)));
    return row(
      null,
      [{ text: padded(name, 16) }, inked(bar, "accent")],
      [{ text: `${tokens(slot.tokens).padStart(10)}${cost(slot.cost).padStart(12)}` }],
    );
  });
}

const text = (
  key: string,
  make: (width: number) => ReadonlyArray<Line>,
  more: Partial<Part> = {},
): Piece => ({ part: { block: block(key, make), ...more }, about: TEXT });
const heading = (key: string, words: string): Piece =>
  text(key, () => [row(null, [bold(words)])], { markable: false });

function limits(
  state: UsageState,
  now: number,
  sources: ReadonlyArray<BrokenSource>,
  shows: Beside["limits"],
): ReadonlyArray<Piece> {
  const { limits: known, questions } = state;
  // T3 has a note for those too, as `quota.lan: …`. Ours leads there.
  const limitNotes = state.limitNotes.filter(
    (note) =>
      !sources.some(({ name }) => note.startsWith(`${name}: `) || note.includes(` · ${name}: `)),
  );
  if (known.length + limitNotes.length + questions.length + sources.length === 0) return [];
  return [
    heading("limits", "Limits"),
    ...state.limits.map((account, index): Piece => ({
      about: { kind: "account", account },
      part: {
        tight: index === 0,
        stop: true,
        block: block(`account:${account.id}`, (width) => {
          const name = accountName(account, state.limits);
          return [
            ...(account.windows.length === 0
              ? [row(null, [{ text: name }], [quiet("no limits known")])]
              : account.windows.map((limit) =>
                  limitLine(`${name}, ${limit.label.toLowerCase()}`, limit, width, now, shows),
                )),
            ...account.resets.flatMap(({ summary }) => paragraph(summary, width, { style: QUIET })),
          ];
        }),
      },
    })),
    ...limitNotes.map((note, index) =>
      text(`note:${note}`, (width) => paragraph(note, width, { style: QUIET }), {
        tight: index > 0,
        markable: false,
      }),
    ),
    ...sources.map((source, index): Piece => ({
      about: { kind: "source", source },
      part: {
        tight: index > 0,
        stop: true,
        block: block(`source:${source.key}`, (width) =>
          paragraph(`${source.name} could not be read. What it said last stays.`, width, {
            symbol: icon("failed"),
          }),
        ),
      },
    })),
    ...state.questions.map((question): Piece => ({
      about: { kind: "question", question },
      part: {
        stop: true,
        block: block(`question:${question.id}`, (width) =>
          paragraph(
            [
              bold(`May T3 Code read what ${question.name} wrote on ${question.machine}?`),
              ...(question.explanation === null ? [] : [quiet(` ${question.explanation}`)]),
            ],
            width,
            { symbol: icon("input") },
          ),
        ),
      },
    })),
  ];
}

/** The first row of the part with the prices. */
export const PRICES = "prices:known";
function priceParts({ own, fetched }: Costs, now: number): ReadonlyArray<Piece> {
  const words =
    fetched === null
      ? ""
      : `${count(fetched.models, "model")}${fetched.at === null ? "" : `, fetched ${fetched.at > now - 60_000 ? "just now" : `${age(fetched.at, now)} ago`}`}`;
  return [
    heading("prices", "Prices"),
    {
      about: { kind: "prices" },
      part: {
        tight: true,
        stop: true,
        block: block(PRICES, () => [row(null, [{ text: "What T3 knows" }], [quiet(words)])]),
      },
    },
    ...[...own.values()].map((one): Piece => ({
      about: { kind: "model", model: one.model },
      part: {
        tight: true,
        block: block(`price:${one.model}`, (width) => [
          row(null, [{ text: shorten(one.model, width - 34) }], [bold(priceWords(one))]),
        ]),
      },
    })),
  ];
}

function counted(state: UsageState, costs: Costs, now: number): ReadonlyArray<Piece> {
  const { total, days } = state;
  const period = heading("period", PERIODS[days]);
  const problems = state.problems.map(({ machine, message }) =>
    text(
      `problem:${machine}`,
      (width) => paragraph(`Without ${machine}. ${message}`, width, { symbol: icon("offline") }),
      { markable: false },
    ),
  );
  if (state.loading)
    return [
      period,
      text(
        "loading",
        (width) =>
          paragraph("Counting. The first time this can take a minute.", width, { style: QUIET }),
        { tight: true },
      ),
      ...problems,
    ];
  if (total.tokens === 0)
    return [
      period,
      text(
        "nothing",
        (width) =>
          paragraph("No agent used anything in this time. o picks another one.", width, {
            style: QUIET,
          }),
        { tight: true },
      ),
      ...problems,
      ...priceParts(costs, now),
    ];
  const parts = [
    [total.input, "sent"],
    [total.cached, "from the cache"],
    [total.cacheWritten, "into the cache"],
    [total.output, "answered"],
    [total.thinking, "of that thinking"],
  ] as const;
  return [
    period,
    text(
      "total",
      (width) => [
        ...paragraph(
          [
            bold(`${tokens(total.tokens)} tokens`),
            { text: `, ${count(total.sessions, "session")}` },
            ...(total.cost === null
              ? []
              : [
                  { text: `, ${total.partlyUnpriced ? "at least " : ""}${cost(total.cost)}` },
                  quiet(" at API prices, not what your subscriptions cost"),
                ]),
          ],
          width,
        ),
        ...paragraph(
          parts
            .filter(([value]) => value > 0)
            .map(([value, words]) => `${tokens(value)} ${words}`)
            .join(", "),
          width,
          { style: QUIET },
        ),
      ],
      { tight: true, stop: true },
    ),
    ...problems,
    heading("agents", "By agent"),
    text(
      "agents:rows",
      (width) => state.agents.map((agent) => amountsRow(agent.name, "", agent.share, agent, width)),
      { tight: true, stop: true },
    ),
    heading("models", "By model"),
    ...state.models.map((model, index): Piece => ({
      about: { kind: "model", model: model.name },
      part: {
        tight: true,
        stop: index === 0,
        block: block(`model:${model.id}`, (width) => [
          amountsRow(model.name, model.agent, model.share, model, width, costs.own.has(model.name)),
        ]),
      },
    })),
    ...priceParts(costs, now),
    heading("days", days === 1 ? "By hour" : "By day"),
    text("days:rows", (width) => dayRows(state, width), { tight: true, stop: true }),
  ];
}

export const usagePieces = (
  state: UsageState,
  now: number,
  beside: Beside,
): ReadonlyArray<Piece> => [
  ...limits(state, now, beside.sources, beside.limits),
  ...counted(state, beside, now),
];
