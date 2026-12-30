/** How the worktree of a new thread is made ready: one line, with its steps below while they run or when one failed. */
import type { SetupStage } from "../../client/areas/setup/types.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Block, Line } from "../../ui/types.ts";
import type { EntryOf } from "./arrange.ts";
import { block, folded, header, lasted, row, underCall } from "./rows.ts";
import { printed, took } from "./words.ts";

const SYMBOLS: Readonly<Record<SetupStage["state"], SymbolName | null>> = {
  pending: null,
  running: "working",
  done: "done",
  skipped: null,
  warning: "limited",
  failed: "failed",
};
/** The last lines say why something failed, or how far it is. */
const LAST = 4;

const linesOf = ({ output, state }: SetupStage) => {
  if (output === null || state === "done" || state === "skipped") return [];
  const lines = printed(output)
    .split("\n")
    .filter((line) => line.trim() !== "");
  return lines.slice(state === "running" ? -1 : -LAST);
};

function stageRow(stage: SetupStage, width: number, now: number): ReadonlyArray<Line> {
  const { label, state, startedAt, endedAt, percent } = stage;
  const symbol = SYMBOLS[state];
  const time = startedAt === null ? "" : took(startedAt, endedAt ?? now);
  const share = state === "running" && percent !== null ? `  ${Math.round(percent)} %` : "";
  const words = `${label}${share}${state === "skipped" ? "  skipped" : ""}`;
  return [
    {
      ...row(
        null,
        [
          symbol ? icon(symbol) : quiet("·"),
          { text: " " },
          {
            text: shorten(words, width - 16),
            ...((state === "pending" || state === "skipped") && { style: QUIET }),
          },
        ],
        [quiet(time)],
      ),
      gutter: 5,
    },
    ...underCall(linesOf(stage), width, {
      column: 2,
      style: state === "failed" ? { ink: "failed" } : QUIET,
      wrapped: false,
    }),
  ];
}

export function setupBlock(entry: EntryOf<"setup">, open: boolean, now: number): Block {
  const { key, state, label, branch, startedAt, endedAt, stages, problem } = entry;
  const symbol =
    state === "failed" ? icon("failed") : state === "cancelled" ? icon("waiting") : folded(open);
  return block(key, (width) => [
    header(
      symbol,
      branch === null ? label : `${label}  ${branch}`,
      lasted(startedAt, endedAt, now),
      width,
    ),
    ...(open ? stages.flatMap((stage) => stageRow(stage, width, now)) : []),
    ...(problem === null ? [] : paragraph(problem, width, { style: QUIET })),
  ]);
}
