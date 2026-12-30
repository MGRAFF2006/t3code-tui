/** Every kind of thing in a conversation as a block. A block is made again only when what it shows changed. */
import type { Attachment, Entry, WorkState } from "../../client/types.ts";
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { createDiff } from "../../ui/text/diff.ts";
import { createMarkdown, type MarkdownBlock } from "../../ui/text/markdown.ts";
import type { Block, Line, Style } from "../../ui/types.ts";
import { age, clockTime, count, running } from "../format.ts";
import type { EntryOf, Item, Subagent, Tool } from "./arrange.ts";
import { FEW, type Opens } from "./opens.ts";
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
import type { DiffFiles } from "./types.ts";
import { callOf, groupWords, took, troubleIn } from "./words.ts";

export interface BlockContext {
  readonly now: number;
  readonly opens: Opens;
  /** The folder of the project, which paths leave out. */
  readonly folder: string | null;
  /** Nothing goes on until the person answers. */
  readonly waiting: boolean;
  /** The machine is not there, so messages wait. */
  readonly away: boolean;
  /** The key that opens the changes, once there is a page for them. */
  readonly diffKey: string | null;
  readonly filesOf: (entry: EntryOf<"changes">) => DiffFiles | null;
}

const TOOL_SYMBOL: Partial<Record<WorkState, SymbolName>> = {
  running: "running",
  failed: "failed",
  declined: "failed",
};
const AGENT_SYMBOL: Readonly<Record<WorkState, SymbolName>> = {
  running: "working",
  done: "done",
  failed: "failed",
  declined: "failed",
  stopped: "waiting",
  idle: "waiting",
};
const DIM: Style = { ink: "quiet", bold: false };

const attachmentRows = (attachments: ReadonlyArray<Attachment>, width: number) =>
  attachments.map((file, index) =>
    row(null, [
      quiet(
        shorten(
          `[${file.type === "image" ? "Image" : "File"} ${index + 1}: ${file.name}]`,
          width - 4,
        ),
      ),
    ]),
  );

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

function message(entry: EntryOf<"message">, before: Block | undefined): Block {
  if (entry.from === "agent") {
    const known = before && "update" in before ? (before as MarkdownBlock) : null;
    const markdown = known ?? createMarkdown(entry.key);
    markdown.update(entry.text, entry.streaming);
    return markdown;
  }
  const yours = entry.from === "you";
  const text = createMarkdown(entry.key, {
    symbol: icon("prompt", yours ? { bold: true } : QUIET),
    right: [quiet(clockTime(entry.at))],
    breaks: true,
    ...(yours && { style: { bold: true } }),
  });
  text.update(entry.text);
  return entry.attachments.length === 0
    ? text
    : withRows(text, (width) => attachmentRows(entry.attachments, width));
}

function unconfirmed(entry: EntryOf<"unconfirmed">, { away }: BlockContext): Block {
  const waiting = entry.problem === null;
  const state = !waiting
    ? inked("not sent", "failed")
    : away
      ? inked("not sent yet", "woke")
      : quiet("sending");
  const text = createMarkdown(entry.key, {
    symbol: icon("prompt", waiting && away ? QUIET : { bold: true }),
    right: [state],
    style: { bold: true },
    breaks: true,
  });
  text.update(entry.text);
  return withRows(text, (width) => [
    ...attachmentRows(entry.attachments, width),
    ...(entry.problem === null ? [] : paragraph(entry.problem, width, { style: QUIET })),
  ]);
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
    if (shown.length > 0) return [...shown];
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

/** T3 only names the program while a lone command runs. Its details have the whole line. */
export const isShortened = (entry: Tool) =>
  entry.action === "command" && entry.state === "running" && !entry.grouped;
function callWith(entry: Tool, { folder, opens }: BlockContext) {
  const call = callOf(entry, folder);
  const command = isShortened(entry) ? opens.detail(entry.key)?.command : null;
  return command ? { ...call, what: command } : call;
}

function tool(entry: Tool, context: BlockContext, column: number): Block {
  const { now, opens } = context;
  const call = callWith(entry, context);
  // `$` means a command, everything else that runs has the sign of work.
  const symbol =
    entry.state === "running" && entry.action !== "command"
      ? "working"
      : (TOOL_SYMBOL[entry.state] ?? null);
  const duration = took(entry.startedAt, entry.endedAt ?? now);
  return block(entry.key, (width) => [
    callRow(call, width, {
      column,
      symbol,
      right: entry.grouped ? [quiet(duration)] : timed(entry.startedAt, duration),
      alone: entry.grouped ? undefined : symbol ? icon(symbol) : folded(opens.level(entry) > 0),
    }),
    ...output(entry, context, entry.grouped ? column : column - 2, width),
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

function fold({ key, agents, label, open }: EntryOf<"fold">, endedAt: number): Block {
  const words =
    agents !== null && agents.active > 0
      ? `${label}, ${agents.active} of ${count(agents.total, "subagent")} still working`
      : label;
  return block(key, (width) => [header(folded(open), words, [quiet(clockTime(endedAt))], width)]);
}

function agentRow(entry: Subagent, names: number, now: number): Block {
  const { label, state, startedAt, endedAt } = entry;
  // Many begin their answer with the name of their task, which already stands there.
  const progress = entry.progress ?? "";
  const said = progress.startsWith(`${label}: `) ? progress.slice(label.length + 2) : progress;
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
            icon(AGENT_SYMBOL[state]),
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

function changes(
  item: Extract<Item, { kind: "changes" }>,
  { filesOf, diffKey }: BlockContext,
): Block {
  const { entry, latest } = item;
  const files = filesOf(entry);
  return block(entry.key, (width) => [
    row(
      icon("changed"),
      [
        { text: `Changed ${count(entry.files, "file")}  ` },
        ...plusMinus(entry.additions, entry.deletions),
      ],
      latest && diffKey !== null ? [quiet(`${diffKey} diff`)] : undefined,
    ),
    ...(files === null
      ? []
      : typeof files === "string"
        ? [row(null, [quiet(files)])]
        : files.map((file) =>
            callRow({ verb: file.verb, what: file.path, isPath: true }, width, {
              column: 8,
              symbol: null,
              right: plusMinus(file.additions, file.deletions),
            }),
          )),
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

/** What a block of this item depends on besides its entry. The same words, the same block. */
export function variantOf(item: Item, context: BlockContext): string {
  const { now, opens, away, folder, diffKey } = context;
  const second = Math.floor(now / 1_000);
  if (item.kind === "earlier") return "";
  if (item.kind === "new") return age(item.since, now);
  if (item.kind === "agents")
    return `${item.open}:${item.total}:${item.active}:${item.agents.map((agent) => agent.revision)}:${item.active > 0 ? second : ""}`;
  if (item.kind === "group")
    return `${item.calls.map((call) => call.revision)}:${item.entry.endedAt === null ? `${second}${context.waiting}` : ""}`;
  if (item.kind === "changes") {
    const files = context.filesOf(item.entry);
    return `${item.latest}:${diffKey}:${files === null ? "" : JSON.stringify(files).length}`;
  }
  const { entry } = item;
  if (entry.kind === "fold") return `${item.endedAt}`;
  const runs = "endedAt" in entry && entry.endedAt === null;
  return `${opens.version(entry.key)}:${runs ? second : ""}:${entry.kind === "unconfirmed" ? away : ""}:${"grouped" in entry && entry.kind === "tool" ? folder : ""}`;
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
    case "agents":
      return agentsHeader(item, now);
    case "changes":
      return changes(item, context);
    case "group": {
      const { entry, calls } = item;
      const { key, open, state, thought: thinks, startedAt, endedAt } = entry;
      const live = state === "running";
      const last = context.opens.lastEnd(entry);
      // A group stays the current one after its last call, and then its time stands still.
      const until = endedAt ?? last ?? (last === undefined && context.waiting ? undefined : null);
      const words = live && open && calls.length > 0 ? groupWords(calls) : entry.label;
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
      if (item.entry.kind === "fold") return fold(item.entry, item.endedAt ?? item.entry.at);
      return entryBlock(item.entry, context, column, names, before);
  }
};

function entryBlock(
  entry: Entry,
  context: BlockContext,
  column: number,
  names: number,
  before: Block | undefined,
): Block {
  const { key } = entry;
  switch (entry.kind) {
    case "message":
      return message(entry, before);
    case "tool":
      return tool(entry, context, column);
    case "thought":
      return thought(entry, context, column);
    case "busy":
      return block(key, () => [row(null, [quiet(entry.label)])]);
    case "plan":
      return plan(entry, context);
    case "tasks":
      return tasks(entry, context);
    case "subagent":
      return agentRow(entry, names, context.now);
    case "error":
      return trouble(entry, context);
    case "notice":
      return notice(entry, context);
    case "queued": {
      return block(key, (width) =>
        paragraph(entry.text, width, {
          symbol: icon("prompt", DIM),
          style: QUIET,
          right: [quiet("queued")],
        }),
      );
    }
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
