/** Every kind of thing in a conversation as a block. A block is made again only when what it shows changed. */
import type { Entry, WorkState } from "../../client/types.ts";
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { createMarkdown } from "../../ui/text/markdown.ts";
import type { Block, Line, Style } from "../../ui/types.ts";
import { age, clockTime, count, running } from "../format.ts";
import type { EntryOf, Item, Subagent, Tool } from "./arrange.ts";
import { readable } from "./contexts.ts";
import { setupBlock } from "./setup.ts";
import type { BlockContext } from "./block-context.ts";
import { thought, tool } from "./call-blocks.ts";
import { attachment, message, shortened, unconfirmed } from "./message-blocks.ts";
import {
  block,
  divider,
  folded,
  header,
  lasted,
  plusMinus,
  row,
  timed,
  verbColumn,
} from "./rows.ts";
import { answersIn, callOf, groupWords, whatRan, withoutShell, withoutUpdates } from "./words.ts";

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

const BY_RESTART = "Stopped by a restart of T3 Code";

function fold(
  { key, agents, label, open }: EntryOf<"fold">,
  endedAt: number,
  declined: number,
  byRestart: boolean,
): Block {
  const working =
    agents !== null && agents.active > 0
      ? `, ${agents.active} of ${count(agents.total, "subagent")} still working`
      : "";
  // T3 says "You stopped" about every turn that did not come to its end.
  const lasted = /^(?:You stopped|Worked) (?:after|for) (.+)$/u.exec(label)?.[1];
  const what = byRestart ? `${BY_RESTART}${lasted ? ` after ${lasted}` : ""}` : label;
  const words = `${what}${working}${declined > 0 ? `, ${declined} declined` : ""}`;
  return block(key, (width) => [header(folded(open), words, [quiet(clockTime(endedAt))], width)]);
}

function agentRow(entry: Subagent, names: number, { now, agentOf }: BlockContext): Block {
  const { label, state, startedAt, endedAt } = entry;
  // Many begin their answer with the name of their task, which already stands there.
  const progress = entry.progress ?? "";
  const words = withoutShell(
    progress.startsWith(`${label}: `) ? progress.slice(label.length + 2) : progress,
  );
  const agent = agentOf(entry);
  const asks = agent?.state === "waiting";
  // T3 tells the agent that started it, so nobody has to answer here.
  const left = agent?.leftQuestion === true ? "left a question open" : null;
  const said = [agent?.model, asks ? "needs an answer" : (left ?? words)]
    .filter(Boolean)
    .join("  ");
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

function notice(entry: EntryOf<"notice">, { opens, isReading }: BlockContext): Block {
  const answers = answersIn(entry.text, opens.detail(entry.key)?.full);
  if (answers !== null)
    return block(entry.key, (width) =>
      answers.flatMap(({ question, answer }, index) =>
        paragraph(
          [quiet(`${question}  `), answer === null ? quiet("skipped") : { text: answer }],
          width,
          {
            symbol: icon("input", QUIET),
            ...(index === 0 && { right: [quiet(clockTime(entry.at))] }),
          },
        ),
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
            ...(entry.thread && isReading && { right: [quiet("Enter opens it")] }),
          })),
      ...(below ? paragraph(below, width, { style: QUIET }) : []),
    ];
  });
}

const upper = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);

const agentWords = (entry: Subagent, { agentOf }: BlockContext) => {
  const agent = agentOf(entry);
  return agent ? `${agent.model}:${agent.state}:${agent.leftQuestion === true}` : "";
};

/** What a block of this item depends on besides its entry. The same words, the same block. */
export function variantOf(item: Item, context: BlockContext): string {
  return `${ownVariant(item, context)}:${context.refused.version()}:${item.kind === "entry" && item.refused === true}`;
}
function ownVariant(item: Item, context: BlockContext): string {
  const { now, opens, folder, diffKey } = context;
  const second = Math.floor(now / 1_000);
  if (
    item.kind === "earlier" ||
    item.kind === "fresh" ||
    item.kind === "stopped" ||
    item.kind === "failed"
  )
    return "";
  if (item.kind === "new") return age(item.since, now);
  if (item.kind === "agents")
    return `${item.open}:${item.total}:${item.active}:${item.agents.map((agent) => agent.revision)}:${item.active > 0 ? second : ""}`;
  if (item.kind === "group")
    return `${item.hidden}:${item.calls.map((call) => call.revision)}:${item.entry.endedAt === null ? `${second}${context.waiting}` : ""}`;
  if (item.kind === "changes") return `${item.latest}:${diffKey}`;
  if (item.kind === "attachment") {
    const picture = context.pictures.of(item.file);
    const state = picture === null || picture === "loading" ? picture : Object.keys(picture)[0];
    return `${state}:${picture === null ? "" : context.room}`;
  }
  const { entry } = item;
  if (entry.kind === "fold") return `${item.endedAt}:${item.byRestart === true}`;
  const runs = "endedAt" in entry && entry.endedAt === null;
  // Only these name a key.
  const reads =
    entry.kind === "tool" ||
    entry.kind === "notice" ||
    entry.kind === "elsewhere" ||
    (entry.kind === "message" && entry.from !== "agent")
      ? context.isReading
      : "";
  return `${entry.kind === "message" && context.formula ? "unicode" : ""}:${opens.version(entry.key)}:${runs ? second : ""}:${reads}:${entry.kind === "tool" ? folder : entry.kind === "subagent" ? agentWords(entry, context) : ""}`;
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
              ? call.live
                ? "Thinking"
                : "Thought"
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
    case "fresh":
      return block(item.key, (width) => [divider("The agent began anew here", width, {})]);
    case "stopped": {
      const { from, to } = item;
      const words = `${item.byRestart ? BY_RESTART : "You stopped"}${from === null ? "" : ` after ${running(from, to)}`}`;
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
      const { refused } = context;
      const isDeclined = (call: Tool) =>
        call.state === "declined" ||
        (call.state === "failed" && refused.wordsFor(call.runId, call.label) !== null);
      // T3 counts once the work is over, but not with every agent.
      const known = Math.max(refused.count(entry.runId, startedAt, endedAt), item.declined ?? 0);
      const declined = live ? known : Math.max(entry.declined, known);
      const words =
        live && open && calls.length > 0
          ? groupWords(calls, isDeclined)
          : whatRan(
              withoutUpdates(entry.label),
              entry.stopped,
              declined,
              live ? 0 : declined - entry.declined,
            );
      const left = item.hidden === undefined ? "" : `, ${item.hidden} not shown`;
      return block(key, (width) => [
        header(
          folded(open),
          thinks !== null && !open ? `${words}  ${thinks}` : `${words}${left}`,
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
          item.byRestart === true,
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
          ...(context.isReading && {
            right: [{ text: "b", style: { bold: true } }, quiet(" opens it")],
          }),
        }),
      );
    case "work":
    case "fold":
    case "changes":
    case "subagents":
      return block(key, () => []);
  }
}
