/** Calls of tools and thoughts as blocks, with as much of their output as is open. */
import type { WorkState } from "../../client/types.ts";
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { createDiff } from "../../ui/text/diff.ts";
import type { Block, Line, Style } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { EntryOf, Tool } from "./arrange.ts";
import type { BlockContext } from "./block-context.ts";
import { FEW } from "./opens.ts";
import { block, callRow, diffStyle, folded, header, lasted, timed, underCall } from "./rows.ts";
import { callOf, cameBack, took, troubleIn } from "./words.ts";

const TOOL_SYMBOL: Partial<Record<WorkState, SymbolName>> = {
  running: "running",
  failed: "failed",
  declined: "failed",
};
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
    const { lines: trouble, others } = troubleIn(cameBack(entry, lines));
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

/** `the edit of src/math.ts`, or the command. */
function declinedWhat(entry: Tool, context: BlockContext): string {
  const { what } = callWith(entry, context);
  return entry.action === "edit" ? `the edit of ${what.replace(/^edit /u, "")}` : what;
}

export function tool(
  entry: Tool,
  context: BlockContext,
  column: number,
  isRefused: boolean,
): Block {
  const { now, opens } = context;
  const said =
    entry.state === "failed" || isRefused
      ? context.refused.wordsFor(entry.runId, entry.label)
      : null;
  const refused = isRefused || said !== null || entry.state === "declined";
  const words = said ?? "";
  const by = isRefused || said !== null ? "You declined" : "Declined";
  const call = refused
    ? { verb: by, what: declinedWhat(entry, context), isPath: false }
    : callWith(entry, context);
  // `$` means a command, everything else that runs has the sign of work.
  const symbol =
    entry.state === "running" && entry.action !== "command"
      ? "working"
      : (TOOL_SYMBOL[entry.state] ?? null);
  const duration = took(entry.startedAt, entry.endedAt ?? now);
  return block(entry.key, (width) => [
    callRow(call, width, {
      column: refused ? by.length + 1 : column,
      symbol: refused ? null : symbol,
      right: entry.grouped ? [quiet(duration)] : timed(entry.startedAt, duration),
      alone:
        refused && !entry.grouped
          ? { text: " " }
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

export function thought(entry: EntryOf<"thought">, context: BlockContext, column: number): Block {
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
