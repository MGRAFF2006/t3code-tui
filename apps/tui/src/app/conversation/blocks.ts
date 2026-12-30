/** Every kind of thing in a conversation as a block. A block is made again only when what it shows changed. */
import type { AgentRow } from "../../client/areas/agents/types.ts";
import type { Entry, WorkState } from "../../client/types.ts";
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { createDiff } from "../../ui/text/diff.ts";
import { createMarkdown, type MarkdownBlock } from "../../ui/text/markdown.ts";
import type { Block, Line, Span, Style } from "../../ui/types.ts";
import { age, clockTime, count, running } from "../format.ts";
import type { EntryOf, Item, Subagent, Tool } from "./arrange.ts";
import { readable } from "./contexts.ts";
import { isLong, LONG } from "./long.ts";
import { setupBlock } from "./setup.ts";
import { FEW, type Opens } from "./opens.ts";
import type { Refused } from "./refused.ts";
import type { Pictures } from "./pictures.ts";
import {
  block,
  callRow,
  diffStyle,
  divider,
  folded,
  header,
  lasted,
  plusMinus,
  row,
  timed,
  underCall,
  verbColumn,
} from "./rows.ts";
import { answersIn, callOf, groupWords, took, troubleIn, withoutUpdates } from "./words.ts";

export interface BlockContext {
  readonly now: number;
  readonly opens: Opens;
  /** The folder of the project, which paths leave out. */
  readonly folder: string | null;
  /** Nothing goes on until the person answers. */
  readonly waiting: boolean;
  /** What the machine of the thread is called. */
  readonly machine: string;
  /** The key that opens the changes, once there is a page for them. */
  readonly diffKey: string | null;
  readonly agentOf: (entry: Subagent) => AgentRow | null;
  readonly refused: Refused;
  readonly pictures: Pictures;
  /** Rows the conversation has on the screen. */
  readonly room: number;
}

const TOOL_SYMBOL: Partial<Record<WorkState, SymbolName>> = {
  running: "running",
  failed: "failed",
  declined: "failed",
};
export const AGENT_SYMBOL: Readonly<Record<WorkState | "waiting", SymbolName>> = {
  running: "working",
  done: "done",
  failed: "failed",
  declined: "failed",
  stopped: "waiting",
  idle: "waiting",
  waiting: "input",
};
const DIM: Style = { ink: "quiet", bold: false };

const sizeOf = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1_000))} kB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The most of the screen a picture takes: it is only drawn while all of it is in sight. */
const pictureRoom = (width: number, room: number) => ({
  width: Math.max(1, width - 5),
  height: Math.max(1, room - 2),
});

function attachment(
  { file, number, key }: Extract<Item, { kind: "attachment" }>,
  { pictures, room }: BlockContext,
): Block {
  const picture = pictures.of(file);
  return block(key, (width) => {
    const name =
      number === 0
        ? `[${file.name}]`
        : `[${file.type === "image" ? "Image" : "File"} ${number}: ${file.name}]`;
    const lines: Array<Line> = [
      row(
        null,
        [quiet(shorten(name, width - 14))],
        file.sizeBytes > 0 ? [quiet(sizeOf(file.sizeBytes))] : undefined,
      ),
    ];
    if (picture === null) return lines;
    if (picture === "loading") return [...lines, row(null, [quiet("Loading")])];
    if ("failed" in picture)
      return [...lines, ...paragraph(picture.failed, width, { style: QUIET })];
    const cells = pictures.cells(picture.png, pictureRoom(width, room));
    return [...lines, ...Array.from({ length: cells?.height ?? 0 }, (): Line => ({ spans: [] }))];
  });
}

/** Where the picture of an open file goes, below its name. */
export function pictureIn(item: Item, context: BlockContext, width: number) {
  if (item.kind !== "attachment") return null;
  const picture = context.pictures.of(item.file);
  if (picture === null || picture === "loading" || "failed" in picture) return null;
  const cells = context.pictures.cells(picture.png, pictureRoom(width, context.room));
  return cells && { ...cells, id: item.file.id, png: picture.png };
}

/** Adds rows under a block without laying the block out again. */
const withRows = (above: Block, more: (width: number) => ReadonlyArray<Line>): Block => {
  let known: { of: ReadonlyArray<Line>; length: number; lines: ReadonlyArray<Line> } | null = null;
  return {
    key: above.key,
    lines: (width) => {
      const of = above.lines(width);
      if (known?.of !== of || known.length !== of.length)
        known = { of, length: of.length, lines: [...of, ...more(width)] };
      return known.lines;
    },
  };
};

/** Longer messages, mostly pasted, show their beginning. Everything else on the page stays within reach. */
const BEGINNING = 12;
const shortened = (whole: Block, opens: boolean): Block => ({
  key: whole.key,
  lines: (width) => {
    const lines = whole.lines(width);
    if (lines.length <= LONG) return lines;
    const words = `… ${count(lines.length - BEGINNING, "more line")}${opens ? ", Enter opens them" : ""}`;
    return [...lines.slice(0, BEGINNING), row(null, [quiet(words)])];
  },
});
/** A message that is only files still says whose it is and how it stands. */
const onlyFiles = (key: string, symbol: Span, state: Span) =>
  block(key, () => [row(symbol, [], [state])]);

function message(
  entry: EntryOf<"message">,
  before: Block | undefined,
  { opens }: BlockContext,
): Block {
  if (entry.from === "agent") {
    const known = before && "update" in before ? (before as MarkdownBlock) : null;
    const markdown = known ?? createMarkdown(entry.key);
    markdown.update(entry.text, entry.streaming);
    return markdown;
  }
  const yours = entry.from === "you";
  if (entry.text.trim() === "" && entry.attachments.length > 0)
    return onlyFiles(
      entry.key,
      icon("prompt", yours ? { bold: true } : QUIET),
      quiet(clockTime(entry.at)),
    );
  const text = createMarkdown(entry.key, {
    symbol: icon("prompt", yours ? { bold: true } : QUIET),
    right: [quiet(clockTime(entry.at))],
    breaks: true,
    ...(yours && { style: { bold: true } }),
  });
  text.update(readable(entry.text));
  return opens.level(entry) > 0 ? text : shortened(text, isLong(entry.text));
}

function unconfirmed(entry: EntryOf<"unconfirmed">, { machine }: BlockContext): Block {
  const { key, state, problem } = entry;
  const says = {
    sending: quiet("sending"),
    waiting: inked("not sent yet", "woke"),
    uncertain: inked("not confirmed", "woke"),
    refused: inked("not sent", "failed"),
  }[state];
  const symbol = icon("prompt", state === "waiting" ? QUIET : { bold: true });
  const why =
    problem ??
    (state === "uncertain"
      ? `${machine} did not answer. Sending again cannot send it twice.`
      : null);
  const text =
    entry.text.trim() === ""
      ? onlyFiles(key, symbol, says)
      : createMarkdown(key, {
          symbol,
          right: [says],
          style: { bold: true },
          breaks: true,
        });
  if ("update" in text) (text as MarkdownBlock).update(readable(entry.text));
  return withRows(shortened(text, false), (width) =>
    why === null ? [] : paragraph(why, width, { style: QUIET }),
  );
}

/** What a call printed, as much of it as is open. */
function output(entry: Tool, context: BlockContext, column: number, width: number): Array<Line> {
  const { opens } = context;
  const level = opens.level(entry);
  if (level === 0) return [];
  const detail = opens.detail(entry.key);
  const said = (words: string) =>
    underCall([words], width, { column, style: QUIET, wrapped: false });
  if (detail === undefined) return entry.state === "failed" && level === 1 ? [] : said("Loading");
  if (detail === null) return level === 1 ? [] : said("T3 has kept no more about this.");
  const { output: lines } = detail;
  if (entry.state === "failed" && level === 1) {
    const { lines: trouble, others } = troubleIn(lines);
    return [
      ...trouble.flatMap((line, index) =>
        underCall([line], width, {
          column,
          style: index === 0 ? { ink: "failed" } : QUIET,
          wrapped: false,
        }),
      ),
      ...(others > 0 ? said(`… ${count(others, "more line")}, Enter opens them`) : []),
    ];
  }
  const command =
    detail.command !== null && detail.command !== callWith(entry, context).what
      ? underCall(detail.command.split("\n"), width, { column, style: {}, wrapped: true })
      : [];
  if (lines.length === 0) return [...command, ...said("No output")];
  if (/^(?:diff --git |--- |@@ )/u.test(lines[0]!)) {
    const shown = createDiff(entry.key, lines.join("\n"), { split: false }).lines(width);
    if (shown.length > 0)
      return level === 1 && shown.length > 2 * FEW
        ? [
            ...shown.slice(0, FEW),
            ...said(`… ${count(shown.length - FEW, "more line")}, Enter opens them`),
          ]
        : [...shown];
  }
  const few = level === 1 && lines.length > FEW;
  // While it runs the news is at the end.
  const live = entry.state === "running";
  const part = !few ? lines : live ? lines.slice(-FEW) : lines.slice(0, FEW);
  const more = few
    ? said(`… ${count(lines.length - FEW, live ? "earlier line" : "more line")}, Enter opens them`)
    : [];
  const styled = part.flatMap((line) =>
    underCall([line], width, {
      column,
      style: entry.action === "edit" ? diffStyle(line) : QUIET,
      wrapped: !few,
    }),
  );
  return [...command, ...(live ? [...more, ...styled] : [...styled, ...more])];
}

/** T3 sometimes only names the program of a lone command. Its details have the whole line. */
export const isShortened = (entry: Tool) =>
  entry.action === "command" &&
  !entry.grouped &&
  (entry.state === "running" || /^Ran \S+$/u.test(entry.label));
function callWith(entry: Tool, { folder, opens }: BlockContext) {
  const call = callOf(entry, folder);
  const command = isShortened(entry) ? opens.detail(entry.key)?.command : null;
  return command ? { ...call, what: command } : call;
}

function tool(entry: Tool, context: BlockContext, column: number, isRefused: boolean): Block {
  const { now, opens } = context;
  const said =
    entry.state === "failed" || isRefused
      ? context.refused.wordsFor(entry.runId, entry.label)
      : null;
  const refused = isRefused || said !== null || entry.state === "declined";
  const words = said ?? "";
  const call = refused
    ? { ...callWith(entry, context), verb: "Declined" }
    : callWith(entry, context);
  // `$` means a command, everything else that runs has the sign of work.
  const symbol =
    entry.state === "running" && entry.action !== "command"
      ? "working"
      : (TOOL_SYMBOL[entry.state] ?? null);
  const duration = took(entry.startedAt, entry.endedAt ?? now);
  return block(entry.key, (width) => [
    callRow(call, width, {
      column: refused ? Math.max(column, 9) : column,
      symbol: refused ? null : symbol,
      right: entry.grouped ? [quiet(duration)] : timed(entry.startedAt, duration),
      alone:
        refused && !entry.grouped
          ? icon("failed", QUIET)
          : entry.grouped
            ? undefined
            : symbol
              ? icon(symbol)
              : folded(opens.level(entry) > 0),
    }),
    ...(refused
      ? words === ""
        ? []
        : underCall([`❯ ${words}`], width, { column, style: {}, wrapped: true })
      : output(entry, context, entry.grouped ? column : column - 2, width)),
  ]);
}

function thought(entry: EntryOf<"thought">, context: BlockContext, column: number): Block {
  const { now, opens } = context;
  const { key, live, text, grouped, startedAt, endedAt } = entry;
  const open = opens.level(entry) > 0;
  const verb = live ? "Thinking" : "Thought";
  const all = opens.detail(key)?.full ?? text;
  const italic: Style = { ink: "quiet", italic: true };
  if (grouped)
    return block(key, (width) => [
      callRow({ verb, what: open ? "" : text, isPath: false }, width, {
        column,
        symbol: null,
        right: [quiet(took(startedAt, endedAt ?? now))],
      }),
      ...(open ? underCall(all.split("\n"), width, { column, style: italic, wrapped: true }) : []),
    ]);
  const isOpen = open || live;
  return block(key, (width) => [
    header(
      folded(isOpen),
      isOpen ? verb : `${verb}  ${text}`,
      lasted(startedAt, endedAt, now),
      width,
    ),
    ...(isOpen ? paragraph(all, width, { style: italic }) : []),
  ]);
}

function tasks(entry: EntryOf<"tasks">, { opens }: BlockContext): Block {
  const open = opens.level(entry) > 0;
  const done = entry.tasks.filter((task) => task.status === "completed").length;
  const current = entry.tasks.find((task) => task.status === "running")?.text ?? "";
  const right = entry.at > 0 ? timed(entry.at, "") : [];
  const words = `Tasks ${done} of ${entry.tasks.length}`;
  return block(entry.key, (width) => [
    row(
      folded(open),
      [
        { text: words },
        quiet(open ? "" : `  ${shorten(current, Math.max(0, width - measure(words) - 21))}`),
      ],
      right,
    ),
    ...(open
      ? entry.tasks.flatMap(({ status, text }) => {
          const symbol = status === "completed" ? "done" : status === "running" ? "working" : null;
          return paragraph(
            [{ text, ...(status !== "running" && { style: QUIET }) }],
            width - 2,
          ).map((line, index): Line => ({
            ...line,
            gutter: 5,
            spans: [
              { text: "   " },
              index === 0 ? (symbol ? icon(symbol) : quiet("·")) : { text: " " },
              { text: " " },
              ...line.spans.slice(1),
            ],
          }));
        })
      : []),
  ]);
}

function fold(
  { key, agents, label, open }: EntryOf<"fold">,
  endedAt: number,
  declined: number,
): Block {
  const working =
    agents !== null && agents.active > 0
      ? `, ${agents.active} of ${count(agents.total, "subagent")} still working`
      : "";
  const words = `${label}${working}${declined > 0 ? `, ${declined} declined` : ""}`;
  return block(key, (width) => [header(folded(open), words, [quiet(clockTime(endedAt))], width)]);
}

function agentRow(entry: Subagent, names: number, { now, agentOf }: BlockContext): Block {
  const { label, state, startedAt, endedAt } = entry;
  // Many begin their answer with the name of their task, which already stands there.
  const progress = entry.progress ?? "";
  const words = progress.startsWith(`${label}: `) ? progress.slice(label.length + 2) : progress;
  const agent = agentOf(entry);
  const asks = agent?.state === "waiting";
  const said = [agent?.model, asks ? "needs an answer" : words].filter(Boolean).join("  ");
  return block(entry.key, (width) => {
    const duration = [quiet(running(startedAt, endedAt ?? now))];
    const most = Math.max(12, Math.min(names, width - 20));
    const name = shorten(label, most);
    const room = width - 6 - most - 10;
    return [
      {
        ...row(
          null,
          [
            asks ? icon("input", { bold: true }) : icon(AGENT_SYMBOL[state]),
            { text: ` ${name}${" ".repeat(Math.max(0, most - measure(name)))}` },
            quiet(said !== "" && room > 8 ? `  ${shorten(said, room)}` : ""),
          ],
          duration,
        ),
        gutter: 5,
      },
    ];
  });
}

function agentsHeader(item: Extract<Item, { kind: "agents" }>, now: number): Block {
  const { agents, active, total, open } = item;
  const words = `${count(total, "subagent")}${active > 0 ? `, ${active} working` : ""}`;
  const from = Math.min(...agents.map((agent) => agent.startedAt));
  const ends = agents.map((agent) => agent.endedAt ?? now);
  return block(item.key, (width) => [
    agents.length === 0
      ? row(icon("working"), [quiet(words)])
      : header(
          folded(open),
          words,
          lasted(from, active > 0 ? null : Math.max(...ends), now),
          width,
        ),
  ]);
}

function changes(item: Extract<Item, { kind: "changes" }>, { diffKey }: BlockContext): Block {
  const { entry, latest } = item;
  return block(entry.key, () => [
    row(
      icon("changed"),
      [
        // T3 counts what is different afterwards, and somebody may have worked there meanwhile.
        { text: `${count(entry.files, "file")} changed during this turn  ` },
        ...plusMinus(entry.additions, entry.deletions),
      ],
      latest && diffKey !== null ? [quiet(`${diffKey} diff`)] : undefined,
    ),
  ]);
}

function plan(entry: EntryOf<"plan">, { opens }: BlockContext): Block {
  const open = opens.level(entry) > 0;
  const text = opens.detail(entry.key)?.full;
  const right = [quiet(clockTime(entry.at))];
  const title = (width: number) =>
    row(icon("plan"), [{ text: shorten(entry.title, width - 12), style: { bold: true } }], right);
  if (!open || text === undefined) return block(entry.key, (width) => [title(width)]);
  const markdown = createMarkdown(entry.key);
  // The row above already is the heading.
  markdown.update(text.replace(/^\s*#+\s+[^\n]+\n*/u, ""), entry.live);
  return block(entry.key, (width) => [title(width), { spans: [] }, ...markdown.lines(width)]);
}

function trouble(entry: EntryOf<"error">, { opens }: BlockContext): Block {
  const open = opens.level(entry) > 0;
  const more = open ? opens.detail(entry.key)?.full : undefined;
  const ink = entry.retrying ? "woke" : "failed";
  const below = more ?? entry.hint;
  return block(entry.key, (width) => [
    ...paragraph(entry.text, width, {
      symbol: icon(entry.retrying ? "waiting" : "failed", { ink, bold: true }),
      style: { ink },
      right: [quiet(clockTime(entry.at))],
    }),
    ...(below && below !== entry.text ? paragraph(below, width, { style: QUIET }) : []),
  ]);
}

function notice(entry: EntryOf<"notice">, { opens }: BlockContext): Block {
  const answers = answersIn(entry.text, opens.detail(entry.key)?.full);
  if (answers !== null)
    return block(entry.key, (width) =>
      answers.flatMap(({ question, answer }, index) =>
        paragraph([quiet(`${question}  `), { text: answer }], width, {
          symbol: icon("input", QUIET),
          ...(index === 0 && { right: [quiet(clockTime(entry.at))] }),
        }),
      ),
    );
  const more = opens.level(entry) > 0 ? opens.detail(entry.key) : undefined;
  const below = more?.full ? more.full.replace(entry.text, "").trim() : "";
  return block(entry.key, (width) => {
    const short = measure(entry.text) <= width - 12 && !entry.text.includes("\n");
    const symbol = entry.level === "info" ? null : entry.level === "error" ? "failed" : "limited";
    return [
      ...(symbol === null && short && entry.thread === null
        ? [divider(entry.text, width, QUIET)]
        : paragraph(entry.text, width, {
            style: QUIET,
            ...(symbol && { symbol: icon(symbol) }),
            ...(entry.thread && { right: [quiet("Enter opens it")] }),
          })),
      ...(below ? paragraph(below, width, { style: QUIET }) : []),
    ];
  });
}

const upper = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);

const agentWords = (entry: Subagent, { agentOf }: BlockContext) => {
  const agent = agentOf(entry);
  return agent ? `${agent.model}:${agent.state}` : "";
};

/** What a block of this item depends on besides its entry. The same words, the same block. */
export function variantOf(item: Item, context: BlockContext): string {
  return `${ownVariant(item, context)}:${context.refused.version()}:${item.kind === "entry" && item.refused === true}`;
}
function ownVariant(item: Item, context: BlockContext): string {
  const { now, opens, folder, diffKey } = context;
  const second = Math.floor(now / 1_000);
  if (item.kind === "earlier" || item.kind === "stopped" || item.kind === "failed") return "";
  if (item.kind === "new") return age(item.since, now);
  if (item.kind === "agents")
    return `${item.open}:${item.total}:${item.active}:${item.agents.map((agent) => agent.revision)}:${item.active > 0 ? second : ""}`;
  if (item.kind === "group")
    return `${item.calls.map((call) => call.revision)}:${item.entry.endedAt === null ? `${second}${context.waiting}` : ""}`;
  if (item.kind === "changes") return `${item.latest}:${diffKey}`;
  if (item.kind === "attachment") {
    const picture = context.pictures.of(item.file);
    const state = picture === null || picture === "loading" ? picture : Object.keys(picture)[0];
    return `${state}:${picture === null ? "" : context.room}`;
  }
  const { entry } = item;
  if (entry.kind === "fold") return `${item.endedAt}`;
  const runs = "endedAt" in entry && entry.endedAt === null;
  return `${opens.version(entry.key)}:${runs ? second : ""}::${entry.kind === "tool" ? folder : entry.kind === "subagent" ? agentWords(entry, context) : ""}`;
}

export interface Neighbours {
  /** How wide the verbs of the group are. */
  readonly column: number;
  /** How wide the names of the subagents are. */
  readonly names: number;
}

export function columnsOf(item: Item, folder: string | null): Neighbours {
  if (item.kind === "group")
    return {
      column: verbColumn(
        item.calls.map((call) =>
          call.kind === "tool"
            ? callOf(call, folder).verb
            : call.kind === "thought"
              ? "Thought"
              : "",
        ),
      ),
      names: 0,
    };
  if (item.kind === "agents")
    return { column: 0, names: Math.max(0, ...item.agents.map(({ label }) => measure(label))) };
  return { column: 8, names: 0 };
}

export const makeBlock = (
  item: Item,
  context: BlockContext,
  { column, names }: Neighbours,
  before: Block | undefined,
): Block => {
  const { now } = context;
  switch (item.kind) {
    case "earlier":
      return block(item.key, () => [row(null, [quiet("Loading earlier messages")])]);
    case "new": {
      const past = age(item.since, now);
      return block(item.key, (width) => [
        divider(`New since you left${past === "now" ? "" : `, ${past} ago`}`, width, {
          bold: true,
        }),
      ]);
    }
    case "stopped": {
      const { from, to } = item;
      const words = `You stopped${from === null ? "" : ` after ${running(from, to)}`}`;
      return block(item.key, () => [row(icon("waiting"), [quiet(words)], [quiet(clockTime(to))])]);
    }
    case "failed":
      return block(item.key, (width) =>
        paragraph("The turn failed. T3 has no words about why.", width, {
          symbol: icon("failed", { ink: "failed", bold: true }),
          style: { ink: "failed" },
          right: [quiet(clockTime(item.at))],
        }),
      );
    case "agents":
      return agentsHeader(item, now);
    case "changes":
      return changes(item, context);
    case "attachment":
      return attachment(item, context);
    case "group": {
      const { entry, calls } = item;
      const { key, open, state, thought: thinks, startedAt, endedAt } = entry;
      const live = state === "running";
      const last = context.opens.lastEnd(entry);
      // A group stays the current one after its last call, and then its time stands still.
      const until = endedAt ?? last ?? (last === undefined && context.waiting ? undefined : null);
      const declined = context.refused.count(entry.runId, startedAt, endedAt);
      const words = `${live && open && calls.length > 0 ? groupWords(calls) : withoutUpdates(entry.label)}${declined > 0 ? `, ${declined} declined` : ""}`;
      return block(key, (width) => [
        header(
          folded(open),
          thinks !== null && !open ? `${words}  ${thinks}` : words,
          until === undefined ? timed(startedAt, "") : lasted(startedAt, until, now),
          width,
        ),
      ]);
    }
    case "entry":
      if (item.entry.kind === "fold")
        return fold(
          item.entry,
          item.endedAt ?? item.entry.at,
          context.refused.count(item.entry.runId),
        );
      return entryBlock(item.entry, context, column, names, before, item.refused === true);
  }
};

function entryBlock(
  entry: Entry,
  context: BlockContext,
  column: number,
  names: number,
  before: Block | undefined,
  refused: boolean,
): Block {
  const { key } = entry;
  switch (entry.kind) {
    case "message":
      return message(entry, before, context);
    case "tool":
      return tool(entry, context, column, refused);
    case "thought":
      return thought(entry, context, column);
    case "setup":
      return setupBlock(entry, context.opens.level(entry) > 0, context.now);
    case "busy":
      return block(key, () => [row(null, [quiet(entry.label)])]);
    case "plan":
      return plan(entry, context);
    case "tasks":
      return tasks(entry, context);
    case "subagent":
      return agentRow(entry, names, context);
    case "error":
      return trouble(entry, context);
    case "notice":
      return notice(entry, context);
    case "queued":
      return shortened(
        block(key, (width) =>
          paragraph(readable(entry.text).trimEnd(), width, {
            symbol: icon("prompt", DIM),
            style: QUIET,
            right: [quiet("queued")],
          }),
        ),
        false,
      );
    case "unconfirmed":
      return unconfirmed(entry, context);
    case "elsewhere":
      return block(key, (width) =>
        paragraph(upper(entry.label), width, {
          style: QUIET,
          right: [{ text: "b", style: { bold: true } }, quiet(" opens it")],
        }),
      );
    case "work":
    case "fold":
    case "changes":
    case "subagents":
      return block(key, () => []);
  }
}
