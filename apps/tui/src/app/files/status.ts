/** The words around an open file: what the keys do now, and what there is to know about it. */
import { bold, inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { HintEntry, Status } from "../types.ts";
import type { Content } from "./content.ts";

export interface Situation {
  readonly content: Content["kind"] | null;
  /** `Comment on line 22`, while one is being written. */
  readonly writing: string | null;
  /** `2 of 7`, while something is looked for. */
  readonly finding: string | null;
  readonly onComment: boolean;
  /** Only its words are shown, not its pages. */
  readonly isDocument: boolean;
  readonly unsaved: boolean;
  readonly range: readonly [from: number, to: number] | null;
  readonly lines: number;
  readonly comments: number;
  readonly begun: number;
  readonly truncated: boolean;
  readonly note: "old" | "new" | "read only" | "not committed" | null;
}

export function hintsOf(now: Situation): ReadonlyArray<HintEntry> {
  if (now.writing !== null)
    return [
      { id: "page.enter", label: "keep" },
      { id: "page.back", label: "leave it" },
      "box.newLine",
    ];
  if (now.finding !== null)
    return [
      { id: "page.enter", label: "next" },
      { keys: "↑↓", label: "previous, next" },
      { id: "page.back", label: "back" },
      { id: "page.other", label: "read from here" },
    ];
  if (now.content === null) return ["file.open", "page.back"];
  if (now.content === "text")
    return [
      { id: "page.step", label: "line" },
      ...(now.onComment ? ["file.editComment", "file.removeComment"] : ["file.comment"]),
      "page.copy",
      ...(now.onComment || now.truncated || now.note === "read only" ? [] : ["file.edit"]),
      "page.back",
      "page.find",
      "file.formatted",
      "file.open",
    ];
  return [
    ...(now.content === "formatted"
      ? [
          { id: "page.turn", label: "page" },
          "file.formatted",
          ...(now.isDocument ? ["file.browser"] : ["file.edit"]),
        ]
      : [{ id: "page.enter", label: "open" }, "file.browser"]),
    { id: "page.copy", label: now.content === "formatted" ? "copy" : "copy path" },
    "page.back",
    "app.menu",
    "file.open",
  ];
}

export function statusOf(now: Situation, columns: number): Status {
  if (now.writing !== null)
    return {
      left: [bold(now.writing)],
      right: columns > 80 ? [quiet("goes with your next message")] : [],
    };
  if (now.finding !== null) return { left: [bold("Find"), quiet(now.finding)], right: [] };
  const left: Array<Span> = [];
  if (now.unsaved) left.push(inked("Your edit is not saved   ", "woke"));
  if (now.range) {
    const [from, to] = now.range;
    const words = from === to ? `Line ${to + 1}` : `Lines ${from + 1} to ${to + 1}`;
    left.push(quiet(`${words} of ${now.lines}`));
  }
  if (now.truncated)
    left.push(
      inked(
        columns < 80 ? "   only its start" : "   only its start, m “Save a copy” has it all",
        "woke",
      ),
    );
  if (now.comments > 0) left.push(inked(`   ${count(now.comments, "comment")}`, "woke"));
  if (now.begun > 0) left.push(inked(`   ${now.begun} not finished`, "woke"));
  if (now.isDocument) left.push(quiet("Only its words"));
  const note =
    now.note === "old"
      ? inked("not up to date", "woke")
      : now.note === "new"
        ? inked("just changed", "woke")
        : quiet(now.note ?? "");
  return { left, right: now.note === null ? [] : [note] };
}
