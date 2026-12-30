/** One failure is written once for every step it went through. Pure. */
import type { DiagnosticsState } from "./types.ts";

type Failure = DiagnosticsState["failures"][number];
type Warning = DiagnosticsState["warnings"][number];

const TAG = /^(?:~?[\w.-]+\/)*\w*(?:Error|Exception|Defect):\s+/u;

/** `~effect/rpc/RpcClientError: RpcClientDefect: The connection ended.` says no more than its end. */
export function inWords(cause: string): string {
  let words = cause.split("\n")[0]!.trim();
  while (TAG.test(words) && words.replace(TAG, "") !== "") words = words.replace(TAG, "");
  const missing = /^NotFound: (ChildProcess|FileSystem)\.\w+ \((.+)\)$/u.exec(words);
  if (missing === null) return words;
  return missing[1] === "ChildProcess"
    ? `A program is not there: ${missing[2]!.split(" ")[0]!}`
    : `A file is not there: ${missing[2]!}`;
}

/** The steps of one failure as one: they all failed as often, for the same reason. */
export function sameFailures(failures: ReadonlyArray<Failure>): ReadonlyArray<Failure> {
  const byCause = new Map<string, Failure>();
  for (const failure of failures) {
    const key = inWords(failure.cause);
    const known = byCause.get(key);
    byCause.set(
      key,
      known
        ? {
            ...known,
            name: known.name.split(", ").includes(failure.name)
              ? known.name
              : `${known.name}, ${failure.name}`,
            count: Math.max(known.count, failure.count),
            lastAt: Math.max(known.lastAt, failure.lastAt),
          }
        : failure,
    );
  }
  return [...byCause.values()].toSorted((left, right) => right.count - left.count);
}

/** Newest first, as they come. */
export function sameWarnings(
  warnings: ReadonlyArray<Omit<Warning, "count">>,
): ReadonlyArray<Warning> {
  const byWords = new Map<string, Warning>();
  for (const warning of warnings) {
    const key = `${warning.level}:${warning.message}`;
    const known = byWords.get(key);
    byWords.set(key, known ? { ...known, count: known.count + 1 } : { ...warning, count: 1 });
  }
  return [...byWords.values()];
}

const PLUMBING = /(?:V\d+|Service|Manager|Store|Api|Rest|Provider|Executor)+$/u;
const apart = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/gu, "$1 $2")
    .replace(/[_-]+/gu, " ")
    .toLowerCase();

/** `ws.rpc.pullRequests.checks` as `Pull requests: checks`. */
export function stepInWords(name: string): string {
  if (/^(?:GET|POST|PUT|PATCH|DELETE)$/u.test(name)) return `Web request (${name})`;
  const parts = name.replace(/^(?:ws\.rpc|mcp\.tool|orchestrationV2)\./u, "").split(".");
  if (parts.some((part) => !/^[\w-]+$/u.test(part))) return name;
  const [what, ...rest] = parts.slice(-2);
  const area = apart(what!.replace(PLUMBING, "") || what!);
  const words = rest.length === 0 ? area : `${area}: ${apart(rest.join(" "))}`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
