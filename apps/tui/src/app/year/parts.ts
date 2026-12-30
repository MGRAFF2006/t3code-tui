/** The year in words and numbers. What T3 has too little for is missing in its report, and then here too. */
// oxlint-disable effecttsgo/global-date -- days of a calendar, for display
import { formatUsd } from "@t3tools/shared/usageFormat";
import type { WrappedRanking, WrappedReport, WrappedTitle } from "@t3tools/shared/wrappedReport";
import { LEAST_MESSAGES, type YearState } from "../../client/areas/year/types.ts";
import { plainly } from "../../client/secrets.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, inked, padded, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Line } from "../../ui/types.ts";
import { block, row } from "../conversation/rows.ts";
import { count } from "../format.ts";
import type { Piece as ReaderPiece } from "../reader.ts";

export type About = { readonly kind: "thread"; readonly id: string } | { readonly kind: "text" };
export type Piece = ReaderPiece<About>;

const TEXT: About = { kind: "text" };
/** The words of T3's own summary. */
export const TITLES: Readonly<Record<WrappedTitle, string>> = {
  airTrafficController: "Air Traffic Controller",
  middleManager: "Middle Manager",
  absenteeBoss: "Absentee Boss",
  speedrunner: "Sprinter",
  nightShift: "Night Shift",
  openingShift: "Opening Shift",
  weekendWarrior: "Weekend Shift",
  remoteWorker: "Remote Worker",
  freeAgent: "Free Agent",
  regular: "Regular",
};
const RANKED: Readonly<Record<WrappedRanking, (value: number) => string>> = {
  agentsAtOnce: (value) => `${number(value)} agents at once`,
  tasksHandedOff: (value) => `${number(value)} tasks handed from agent to agent`,
  agentMinutesPerPrompt: (value) => `${number(value)} minutes of work for each message`,
  busiestDay: (value) => `${number(value)} messages on the busiest day`,
  nightPrompts: (value) => `${share(value)} of the messages at night`,
  earlyPrompts: (value) => `${share(value)} of the messages early in the morning`,
  weekendPrompts: (value) => `${share(value)} of the messages at the weekend`,
  phonePrompts: (value) => `${share(value)} of the messages from the phone`,
};

const number = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 });
const share = (value: number) => `${Math.round(value * 100)} %`;
const top = (percent: number) => `Top ${percent < 1 ? percent.toFixed(1) : Math.round(percent)} %`;
const dollars = (value: number) => formatUsd(value, "en-US");
const hours = (value: number) => `${number(value)} hours`;
const day = (at: string | number) => new Date(at).toISOString().slice(0, 10);
const clock = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const text = (
  key: string,
  lines: (width: number) => ReadonlyArray<Line>,
  more: Partial<Part> = {},
  about: About = TEXT,
): Piece => ({ about, part: { block: block(key, lines), ...more } });
const heading = (words: string): Piece =>
  text(`heading:${words}`, () => [row(null, [bold(words)])], { markable: false });
const say = (key: string, words: string, more: Partial<Part> = {}): Piece =>
  text(key, (width) => paragraph(words, width), more);

/** Rows of a name, a line as long as its share, and the number. */
const bars = (
  rows: ReadonlyArray<readonly [name: string, value: number | null]>,
  words: (value: number) => string,
  width: number,
): ReadonlyArray<Line> => {
  const most = Math.max(1, ...rows.map(([, value]) => value ?? 0));
  const names = Math.min(24, Math.max(...rows.map(([name]) => name.length)) + 2);
  const room = Math.min(40, width - 3 - names - 14);
  return rows.map(([name, value]) => {
    const shown = shorten(name, names - 1);
    if (value === null || value === 0)
      return row(null, [quiet(shown)], [quiet(value === null ? "too little" : words(0))]);
    const bar = room < 8 ? "" : "─".repeat(Math.max(1, Math.round((value / most) * room)));
    return row(
      null,
      [{ text: padded(shown, names) }, inked(bar, "accent")],
      [{ text: words(value) }],
    );
  });
};

const periodName = (start: string, unit: WrappedReport["unit"]) =>
  unit === "month"
    ? MONTHS[new Date(start).getUTCMonth()]!
    : unit === "week"
      ? `Week of ${start}`
      : start;

function report(
  year: WrappedReport,
  titleOf: (threadId: string) => string | null,
): ReadonlyArray<Piece> {
  const { promptsPerDay, hours: byHour, mainModel, handoffs, peak, longestThread } = year;
  const { away, workday, launches, spend, machines, rankings } = year;
  const longest = longestThread ? titleOf(longestThread.threadId) : null;
  return [
    text("title", (width) => [
      ...paragraph(
        [
          { text: "Your job in " },
          bold(String(year.year)),
          { text: ": " },
          inked(TITLES[year.title], "accent"),
        ],
        width,
      ),
      ...paragraph(
        `${number(year.prompts)} messages${year.since === null ? "" : ` since ${year.since}`}, ${number(year.settledThreads)} threads settled.${year.startedBeforePercent === undefined ? "" : ` You began before ${Math.round(year.startedBeforePercent)} % of everybody.`}`,
        width,
      ),
    ]),
    ...rankings.map(({ stat, value, typical, topPercent }, index) =>
      text(
        `rank:${stat}`,
        (width) =>
          paragraph(
            [
              bold(`${top(topPercent)}: `),
              { text: RANKED[stat](value) },
              quiet(
                `, others usually ${stat.endsWith("Prompts") ? share(typical) : number(typical)}`,
              ),
            ],
            width,
          ),
        { tight: index > 0 },
      ),
    ),
    ...(promptsPerDay && promptsPerDay.bars.length > 1
      ? [
          heading("Messages a day"),
          text(
            "periods",
            (width) =>
              bars(
                promptsPerDay.bars.map(({ start, value }) => [periodName(start, year.unit), value]),
                number,
                width,
              ),
            { tight: true, stop: true },
          ),
        ]
      : []),
    ...(byHour
      ? [
          heading("Time of day"),
          say(
            "hours",
            `Most of them between ${clock(byHour.busiest)} and ${clock(byHour.busiest + 1)}.${byHour.quiet ? ` Almost none from ${clock(byHour.quiet.from)} to ${clock(byHour.quiet.from + byHour.quiet.length)}.` : ""}`,
            { tight: true, stop: true },
          ),
          text(
            "hours:rows",
            (width) =>
              bars(
                byHour.prompts.map((value, hour) => [clock(hour), value]),
                number,
                width,
              ),
            { tight: true },
          ),
        ]
      : []),
    ...(mainModel && mainModel.ranking.length > 0
      ? [
          heading("The model of the day"),
          text(
            "models",
            (width) =>
              bars(
                mainModel.ranking.map(({ model, days }) => [plainly(model.name), days]),
                (days) => count(days, "day"),
                width,
              ),
            { tight: true, stop: true },
          ),
        ]
      : []),
    ...(handoffs && handoffs.length > 0
      ? [
          heading("Handed from one to another"),
          text(
            "handoffs",
            () =>
              handoffs.map(({ from, to, tasks }) =>
                row(
                  null,
                  [{ text: `${plainly(from.name)} to ${plainly(to.name)}` }],
                  [{ text: count(tasks, "task") }],
                ),
              ),
            { tight: true, stop: true },
          ),
        ]
      : []),
    heading("Agents at work"),
    say(
      "peak",
      `At most ${count(year.peakAgents, "agent")} at the same moment${peak ? `, on ${day(peak.at)}` : ""}.`,
      { tight: true, stop: true },
    ),
    ...(away
      ? [
          say(
            "away",
            `They worked ${hours(away.agentHours)} while you were away for ${hours((away.endedAt - away.startedAt) / 3_600_000)}, on ${day(away.startedAt)}.`,
            { tight: true },
          ),
        ]
      : []),
    ...(workday
      ? [
          say(
            "workday",
            `On ${workday.day} they did ${hours(workday.agentHours)} of work in one day.`,
            { tight: true },
          ),
        ]
      : []),
    ...(longestThread
      ? [
          text(
            "longest",
            (width) =>
              paragraph(
                [
                  {
                    text: `The longest thread has ${count(longestThread.prompts, "message")} from you`,
                  },
                  ...(longest === null ? [{ text: "." }] : [{ text: ": " }, bold(longest)]),
                ],
                width,
              ),
            { tight: true },
            longest === null ? TEXT : { kind: "thread", id: longestThread.threadId },
          ),
        ]
      : []),
    ...(launches && launches.length > 0
      ? [
          heading("New models"),
          text(
            "launches",
            () =>
              launches.map(({ model, launchedAt, triedAt }) => {
                const later = Math.max(0, (triedAt - launchedAt) / 3_600_000);
                return row(
                  null,
                  [{ text: plainly(model.name) }],
                  [
                    {
                      text:
                        later < 1
                          ? "tried within the hour"
                          : `tried ${later < 48 ? hours(Math.round(later)) : count(Math.round(later / 24), "day")} after it came`,
                    },
                  ],
                );
              }),
            { tight: true, stop: true },
          ),
        ]
      : []),
    ...(spend
      ? [
          heading("At API prices"),
          text(
            "spend",
            (width) => [
              ...paragraph(
                [
                  bold(dollars(spend.totalUsd)),
                  { text: ` from ${spend.since} to ${spend.until}` },
                  quiet(", not what your subscriptions cost"),
                ],
                width,
              ),
              ...(spend.peakDay
                ? paragraph(
                    `The most on one day: ${dollars(spend.peakDay.usd)}, on ${spend.peakDay.day}.`,
                    width,
                  )
                : []),
              ...bars(
                [
                  ...spend.models.map(({ model, usd }) => [plainly(model.name), usd] as const),
                  ...(spend.restUsd > 0 ? [["others", spend.restUsd] as const] : []),
                ],
                dollars,
                width,
              ),
            ],
            { tight: true, stop: true },
          ),
          ...(machines && machines.list.length > 0
            ? [
                text("machines", (width) => [
                  row(null, [
                    quiet(
                      machines.countsOtherTools
                        ? "By machine, with what its agents used beside T3 Code"
                        : "By machine",
                    ),
                  ]),
                  ...bars(
                    machines.list.map(({ label, usd }) => [plainly(label), usd]),
                    dollars,
                    width,
                  ),
                  ...(machines.isComplete
                    ? []
                    : paragraph("Not everything could be counted.", width, { style: QUIET })),
                ]),
              ]
            : []),
        ]
      : []),
  ];
}

export function yearPieces(
  { loading, report: year, missing, unasked }: YearState,
  titleOf: (threadId: string) => string | null,
): ReadonlyArray<Piece> {
  const gone = missing.map(({ machine, why }) =>
    text(
      `missing:${machine}`,
      (width) =>
        paragraph(`Without ${plainly(machine)}. ${why}`, width, { symbol: icon("offline") }),
      { tight: true, markable: false },
    ),
  );
  const quietly = (words: string) =>
    text("words", (width) => paragraph(words, width, { style: QUIET }));
  if (loading) return [quietly("Adding up the year. This can take a few seconds."), ...gone];
  if (year === null) return [quietly("No machine could tell anything about the year."), ...gone];
  if (year.prompts < LEAST_MESSAGES)
    return [
      quietly(
        `${count(year.prompts, "message")} in ${year.year}. That is too little for a summary, it begins with ${LEAST_MESSAGES}.`,
      ),
      ...gone,
    ];
  return [
    ...report(year, titleOf),
    ...(unasked > 0
      ? [
          say(
            "unasked",
            `${count(unasked, "agent")} waits for your word whether T3 Code may count what it did outside. “Usage” asks.`
              .replace(/^(\d+ agents) waits/u, "$1 wait")
              .replace("what it did", unasked === 1 ? "what it did" : "what they did"),
          ),
        ]
      : []),
    ...(gone.length > 0 ? [heading("Not in it"), ...gone] : []),
  ];
}
