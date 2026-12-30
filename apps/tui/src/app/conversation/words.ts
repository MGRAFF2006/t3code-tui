/** The words and times of the conversation, apart from how they are drawn. */
import * as NodeUtil from "node:util";
import type { Entry, WorkState } from "../../client/types.ts";
import { count, running } from "../format.ts";
import type { Tool } from "./arrange.ts";

/** `0.2s`, `21s`, `2m 05s`. Under ten seconds a tenth says something. */
export function took(from: number, to: number): string {
  const seconds = Math.max(0, to - from) / 1_000;
  if (seconds >= 10) return running(from, to);
  return `${(Math.ceil(seconds * 10) / 10).toFixed(1)}s`;
}

/** T3 says this instead of a path when a call failed. */
export const FAILED = /^Failed to (\w+) (\S.*)$/su;

export interface Call {
  readonly verb: string;
  readonly what: string;
  readonly isPath: boolean;
}

const COMMAND: Readonly<Record<WorkState, string>> = {
  running: "Running",
  done: "Ran",
  failed: "Ran",
  declined: "Not run",
  stopped: "Stopped",
  idle: "Ran",
};
/** T3 names what a call did in one sentence. Its first word goes into the column of verbs. */
const FIRST_WORD =
  /^(Read|Reading|Edited|Editing|Created|Creating|Deleted|Deleting|Moved|Moving|Wrote|Writing|Changed|Changing|Ran|Running|Searched|Searching|Fetched|Fetching|Viewed|Viewing|Opened|Listed|Found)\s+(\S.*)$/su;
const USUAL: Partial<Record<Tool["action"], readonly [running: string, done: string]>> = {
  edit: ["Editing", "Edited"],
  read: ["Reading", "Read"],
};

/** Codex names the shell around a command while it runs. A long one may be cut, then its last quote is missing. */
export function withoutShell(command: string): string {
  const [, quote, rest] =
    /^(?:\/\S*\/)?(?:ba|z|da)?sh -l?c (["'])(.*)$/su.exec(command.trim()) ?? [];
  if (quote === undefined || rest === undefined) return command;
  if (!rest.endsWith(quote) && !rest.endsWith("…")) return command;
  const inner = rest.endsWith(quote) ? rest.slice(0, -1) : rest;
  return quote === "'" ? inner.replaceAll("'\\''", "'") : inner.replace(/\\(["\\$`])/gu, "$1");
}

/** Files are named as seen from the project. */
export function fromProject(path: string, folder: string | null): string {
  if (folder !== null && path.startsWith(`${folder}/`)) return path.slice(folder.length + 1);
  return path.replace(/^\/(?:home|Users)\/[^/]+\//u, "~/");
}

export function callOf(entry: Tool, folder: string | null): Call {
  const { action, state, label } = entry;
  const [, deed, about] = FAILED.exec(label) ?? [];
  if (deed !== undefined && about !== undefined)
    return { verb: "Could not", what: `${deed} ${fromProject(about, folder)}`, isPath: false };
  const [, first, rest] = FIRST_WORD.exec(label) ?? [];
  if (action === "command") {
    // T3 puts its own word before what the agent said about the command.
    const [, said] = /^(?:Running|Stopped|Declined|Failed) · (.+)$/su.exec(label) ?? [];
    const what = said ?? (first === "Ran" || first === "Running" ? rest! : label);
    return { verb: COMMAND[state], what, isPath: false };
  }
  if (first !== undefined && rest !== undefined) {
    const isPath = /^[/~.]?[^\s"']*\/|^[^\s"']+\.\w+$/u.test(rest) && action !== "web";
    return { verb: first, what: isPath ? fromProject(rest, folder) : rest, isPath };
  }
  const usual = USUAL[action];
  if (!usual) return { verb: "", what: label, isPath: false };
  return {
    verb: usual[state === "running" ? 0 : 1],
    what: fromProject(label, folder),
    isPath: true,
  };
}

/** The calls of a group in words, `Changed 2 files, running 1 command`. T3 only names the last one while it works. */
export function groupWords(
  calls: ReadonlyArray<Entry>,
  isDeclined: (call: Tool) => boolean = ({ state }) => state === "declined",
): string {
  const counts = new Map<string, number>();
  let stopped = 0;
  let declined = 0;
  for (const call of calls) {
    if (call.kind !== "tool") continue;
    // Only what really ran counts as done.
    if (isDeclined(call)) declined += 1;
    else if (call.state === "stopped") stopped += 1;
    if (isDeclined(call) || call.state === "stopped") continue;
    const live = call.state === "running";
    const kind = `${call.action}${live ? ":now" : ""}`;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const words = [...counts].map(([kind, number]) => {
    switch (kind) {
      case "read":
        return `read ${count(number, "file")}`;
      case "read:now":
        return `reading ${count(number, "file")}`;
      case "edit":
        return `changed ${count(number, "file")}`;
      case "edit:now":
        return `changing ${count(number, "file")}`;
      case "command":
        return `ran ${count(number, "command")}`;
      case "command:now":
        return `running ${count(number, "command")}`;
      case "search":
      case "search:now":
        return `searched ${count(number, "time")}`;
      default:
        return kind.endsWith(":now")
          ? `using ${count(number, "tool")}`
          : `used ${count(number, "tool")}`;
    }
  });
  if (stopped > 0) words.push(`${stopped} stopped`);
  if (declined > 0) words.push(`${declined} declined`);
  const text = words.join(", ");
  return text === "" ? "Thinking" : text[0]!.toUpperCase() + text.slice(1);
}

/** T3 counts its own notices as updates, which says nothing: they stand below when the group is open. */
export function withoutUpdates(label: string): string {
  const text = label
    .replace(/(?:, | and )?received \d+ updates?/iu, "")
    .replace(/^(?:, | and )/u, "");
  if (text === label) return label;
  return text === "" ? "Notes of T3" : text[0]!.toUpperCase() + text.slice(1);
}

/** T3 says of a stopped command that it ran. What was declined it only calls tried. */
/** `isRun`: how many of the declined ones T3 took for commands that ran. */
export function whatRan(label: string, stopped: number, declined: number, isRun = 0): string {
  const ran = label
    .replace(/\bran (\d+) commands?/iu, (words, number: string) => {
      const left = Number(number) - stopped - isRun;
      if (stopped + isRun === 0 || left < 0) return words;
      return left === 0 ? "" : words.replace(/\d+ commands?/u, count(left, "command"));
    })
    .replace(/^(?:, | and )|(?:, | and )$/gu, "")
    .replace(/, (?:, |and )/u, ", ");
  const text = [
    ran,
    stopped > 0 ? `${stopped} stopped` : "",
    declined > 0 ? `${declined} declined` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** Text a program printed, as a terminal would have left it. */
export function printed(text: string): string {
  return NodeUtil.stripVTControlCharacters(text)
    .split("\n")
    .map((line) => {
      const end = line.endsWith("\r") ? line.slice(0, -1) : line;
      return end.slice(end.lastIndexOf("\r") + 1);
    })
    .join("\n")
    .trimEnd();
}

export interface Detail {
  /** Everything, for copying. */
  readonly full: string;
  /** The whole command, which its row may only name or cut. */
  readonly command: string | null;
  /** What came out, without the call that stands above it. */
  readonly output: ReadonlyArray<string>;
}

export function readDetail(entry: Entry, raw: string | null): Detail | null {
  if (raw === null) return null;
  const full = printed(raw);
  if (entry.kind !== "tool")
    return { full, command: null, output: full === "" ? [] : full.split("\n") };
  // A call is handed over as its input, an empty line, and its output. What was read stands in the row already.
  const call =
    entry.action === "command"
      ? /^\$ .*?(?:\n\n|$)/su
      : entry.action === "read" || entry.action === "search" || entry.action === "web"
        ? /^.*?\n\n/su
        : /^$/u;
  const output = full.replace(call, "").replace(/^\n+/u, "");
  const line = entry.action === "command" ? call.exec(full)?.[0].trim().replace(/^\$ /u, "") : null;
  const command = line == null ? null : withoutShell(line);
  return { full, command, output: output === "" ? [] : output.split("\n") };
}

/** What came back from a tool of the agent, without the names and values it was called with. */
export function cameBack(entry: Tool, output: ReadonlyArray<string>): ReadonlyArray<string> {
  const isKnown = ["command", "edit", "read", "search", "web"].includes(entry.action);
  if (isKnown || !/^\w+:(?: |$)/u.test(output[0] ?? "")) return output;
  const end = output.findIndex((line) => line.trim() === "");
  return end < 0 ? [] : output.slice(end + 1);
}

const TROUBLE = /\b(?:fail(?:ed|ure)?|error|exception|denied|refused|not found|no route|panic)\b/iu;

/** Two lines that say why a call failed, and how many others there are. */
export function troubleIn(output: ReadonlyArray<string>): {
  readonly lines: ReadonlyArray<string>;
  readonly others: number;
} {
  const said = output.filter((line) => line.trim() !== "");
  const first = said.findIndex((line) => TROUBLE.test(line));
  const lines = first < 0 ? said.slice(0, 2) : said.slice(first, first + 2);
  return { lines: lines.map((line) => line.trim()), others: said.length - lines.length };
}

/** The words of an entry, for the clipboard. */
export function wordsOf(entry: Entry): string {
  switch (entry.kind) {
    case "message":
    case "queued":
    case "unconfirmed":
    case "thought":
    case "notice":
      return entry.text;
    case "error":
      return [entry.text, entry.hint].filter(Boolean).join("\n");
    case "tasks":
      return entry.tasks.map(({ text }) => text).join("\n");
    case "plan":
      return entry.title;
    case "setup":
      return [entry.label, ...entry.stages.map(({ label, output }) => `${label}\n${output ?? ""}`)]
        .join("\n")
        .trimEnd();
    case "changes":
      return "";
    default:
      return entry.label;
  }
}

const flat = (text: string) => text.replace(/\s+/gu, " ").trim();
/**
 * What was asked and answered. T3 names the questions in one line, `One? · Two?`, and has a block for each in the detail:
 * the question, then the answer and its files, or nothing when it was skipped. null when nobody answered any.
 */
export function answersIn(
  text: string,
  detail: string | undefined,
): ReadonlyArray<{ readonly question: string; readonly answer: string | null }> | null {
  let left = flat(text);
  const found: Array<{ question: string; answer: string | null }> = [];
  for (const part of detail?.trim().split(/\n{2,}/u) ?? []) {
    const lines = part.split("\n");
    const isQuestion = (words: string) =>
      left === words ||
      left.startsWith(`${words} · `) ||
      (left.endsWith("…") && words.startsWith(left.slice(0, -1)));
    const until = lines.findIndex((_, index) =>
      isQuestion(flat(lines.slice(0, index + 1).join(" "))),
    );
    const last = found.at(-1);
    if (until >= 0) {
      const question = flat(lines.slice(0, until + 1).join(" "));
      found.push({ question, answer: flat(lines.slice(until + 1).join(" ")) || null });
      left = left.slice(question.length).replace(/^ · /u, "");
    } else if (last) last.answer = flat(`${last.answer ?? ""} ${part}`);
    else return null;
  }
  return found.some(({ answer }) => answer !== null) ? found : null;
}
