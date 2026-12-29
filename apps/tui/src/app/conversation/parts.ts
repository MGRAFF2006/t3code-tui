/** The simple conversation: every entry as wrapped text. The full one takes the place of this file. */
import type { Entry } from "../../client/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { createMarkdown, createText, type MarkdownBlock } from "../../ui/text/markdown.ts";
import type { Block, Span } from "../../ui/types.ts";
import { clockTime, running } from "../format.ts";

type Of<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;

const folded = (open: boolean) => icon(open ? "open" : "closed");
const time = (at: number): ReadonlyArray<Span> => [quiet(clockTime(at))];
const spent = (from: number, to: number | null, now: number): ReadonlyArray<Span> => [
  quiet(`${clockTime(from)}  ${running(from, to ?? now).padStart(6)}`),
];

const STATES: Partial<Record<Of<"tool">["state"], SymbolName>> = {
  running: "running",
  failed: "failed",
  declined: "failed",
};

function lineOf(entry: Exclude<Entry, Of<"message">>, now: number): Block {
  const { key } = entry;
  const line = (text: string, symbol?: Span, right?: ReadonlyArray<Span>, ink?: "text") =>
    createText(key, text, {
      ...(symbol && { symbol }),
      ...(right && { right }),
      ...(ink !== "text" && { style: QUIET }),
    });
  switch (entry.kind) {
    case "fold":
      return line(entry.label, folded(entry.open), time(entry.at));
    case "work":
      return line(entry.label, folded(entry.open), spent(entry.startedAt, entry.endedAt, now));
    case "tool": {
      const state = STATES[entry.state];
      return line(
        entry.label,
        state && icon(state),
        [quiet(running(entry.startedAt, entry.endedAt ?? now))],
        "text",
      );
    }
    case "thought":
      return line(entry.text);
    case "busy":
      return line(entry.label, icon("working"));
    case "plan":
      return line(entry.title, icon("plan"), time(entry.at), "text");
    case "tasks": {
      const done = entry.tasks.filter((task) => task.status === "completed").length;
      const current = entry.tasks.find((task) => task.status === "running")?.text ?? "";
      return line(`Tasks ${done} of ${entry.tasks.length}  ${current}`, folded(false));
    }
    case "changes":
      return line(
        `Changed ${entry.files} ${entry.files === 1 ? "file" : "files"}  +${entry.additions} −${entry.deletions}`,
        icon("changed"),
        undefined,
        "text",
      );
    case "subagents":
      return line(entry.label, folded(entry.open));
    case "subagent":
      return line(
        `${entry.label}  ${entry.progress ?? ""}`,
        icon(entry.state === "running" ? "working" : entry.state === "failed" ? "failed" : "done"),
        spent(entry.startedAt, entry.endedAt, now),
      );
    case "error":
      return line(
        entry.hint ? `${entry.text}\n${entry.hint}` : entry.text,
        icon("failed"),
        time(entry.at),
        "text",
      );
    case "notice":
      return line(entry.text);
    case "queued":
      return line(entry.text, icon("prompt", QUIET), [quiet("queued")]);
    case "unconfirmed":
      return line(
        entry.problem ? `${entry.text}\n${entry.problem}` : entry.text,
        icon("prompt"),
        [inked(entry.problem ? "not sent" : "sending", entry.problem ? "failed" : "quiet")],
        "text",
      );
    case "elsewhere":
      return line(`${entry.label} (${entry.what}). b opens it in the browser`);
  }
}

const runs = (entry: Entry) =>
  "startedAt" in entry && "endedAt" in entry && entry.endedAt === null && entry.startedAt > 0;

/** Keeps the block of an entry until the entry changes. */
export function createParts(): (entries: ReadonlyArray<Entry>, now: number) => ReadonlyArray<Part> {
  let known = new Map<string, { readonly entry: Entry; readonly part: Part }>();
  return (entries, now) => {
    const next: typeof known = new Map();
    const parts = entries.map((entry): Part => {
      const before = known.get(entry.key);
      if (before?.entry === entry && !runs(entry)) {
        next.set(entry.key, before);
        return before.part;
      }
      let block: Block;
      if (entry.kind === "message") {
        const yours = entry.from !== "agent";
        const kept = before?.entry.kind === "message" ? (before.part.block as MarkdownBlock) : null;
        const markdown =
          kept ??
          createMarkdown(entry.key, {
            ...(yours && {
              symbol: icon("prompt", { bold: true }),
              right: time(entry.at),
              style: bold("").style!,
              breaks: true,
            }),
          });
        markdown.update(entry.text, entry.streaming);
        block = markdown;
      } else block = lineOf(entry, now);
      const part: Part = {
        block,
        stop: entry.kind === "message" && entry.from === "you",
        tight: "grouped" in entry && entry.grouped,
      };
      next.set(entry.key, { entry, part });
      return part;
    });
    known = next;
    return parts;
  };
}
