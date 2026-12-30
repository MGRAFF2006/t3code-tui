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

/** Files are named as seen from the project. */
export function fromProject(path: string, folder: string | null): string {
  if (folder !== null && path.startsWith(`${folder}/`)) return path.slice(folder.length + 1);
  return path.replace(/^\/(?:home|Users)\/[^/]+\//u, "~/");
}

export function callOf(entry: Tool, folder: string | null): Call {
  const { action, state, label } = entry;
  const [, first, rest] = FIRST_WORD.exec(label) ?? [];
  if (action === "command") {
    const what = first === "Ran" || first === "Running" ? rest! : label;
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
export function groupWords(calls: ReadonlyArray<Entry>): string {
  const counts = new Map<string, number>();
  for (const call of calls) {
    if (call.kind !== "tool") continue;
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
  const text = words.join(", ");
  return text === "" ? "Thinking" : text[0]!.toUpperCase() + text.slice(1);
}

interface RawItem {
  readonly type?: string;
  readonly oldStr?: string;
  readonly newStr?: string;
  readonly prompt?: string;
  readonly result?: string;
  readonly prose?: string;
  readonly questions?: ReadonlyArray<{ readonly question: string }>;
  readonly answers?: Readonly<Record<string, unknown>>;
}

const signed = (text: string | undefined, sign: string) =>
  text ? text.split("\n").map((line) => `${sign}${line}`) : [];

/** The client hands over the raw record where T3 has no text for it. Only what a person can read stays. */
function fromRecord(text: string): string | null {
  let item: RawItem;
  try {
    item = (JSON.parse(text) as { readonly item?: RawItem }).item ?? {};
  } catch {
    return text;
  }
  const parts = [
    ...signed(item.oldStr, "-"),
    ...signed(item.newStr, "+"),
    ...(item.questions ?? []).map(({ question }) => question),
    ...Object.values(item.answers ?? {}).map((answer) => `${SAID} ${plainAnswer(answer)}`),
    ...(item.prompt ? [item.prompt] : []),
    ...(item.result ? [item.result] : []),
  ];
  return parts.length === 0 ? null : parts.join("\n");
}
const SAID = "❯";
const plainAnswer = (answer: unknown): string =>
  Array.isArray(answer)
    ? answer.map(plainAnswer).join(", ")
    : typeof answer === "string"
      ? answer
      : JSON.stringify(answer);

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
  const text = raw?.startsWith('{\n  "visibility"') ? fromRecord(raw) : raw;
  if (text === null) return null;
  const full = printed(text);
  if (entry.kind !== "tool")
    return { full, command: null, output: full === "" ? [] : full.split("\n") };
  // A call is handed over as its input, an empty line, and its output.
  const call = entry.action === "command" ? /^\$ .*?(?:\n\n|$)/su : /^\{\n.*?\n\}(?:\n\n|$)/su;
  const output = full.replace(call, "").replace(/^\n+/u, "");
  const command =
    entry.action === "command" ? (call.exec(full)?.[0].trim().replace(/^\$ /u, "") ?? null) : null;
  return { full, command, output: output === "" ? [] : output.split("\n") };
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
    case "changes":
      return "";
    default:
      return entry.label;
  }
}

/** What was asked and answered, when the details of a notice are that. T3 writes both under each other. */
export function answersIn(
  text: string,
  detail: string | undefined,
): ReadonlyArray<{ readonly question: string; readonly answer: string }> | null {
  const lines = detail?.split("\n").filter((line) => line.trim() !== "") ?? [];
  if (lines.length < 2 || lines.length % 2 !== 0 || !text.startsWith(lines[0]!.slice(0, 40)))
    return null;
  return Array.from({ length: lines.length / 2 }, (_, index) => ({
    question: lines[index * 2]!,
    answer: lines[index * 2 + 1]!,
  }));
}
