/**
 * What a text refers to, for drawing it shorter than it is written. Pure and light, because a box asks for it with every
 * key; T3's own parsers load a whole Markdown reader.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadRef } from "../../types.ts";

export interface Reference {
  readonly start: number;
  readonly end: number;
  readonly kind: "thread" | "file" | "model" | "pull request" | "link";
  readonly label: string;
  readonly thread: ThreadRef | null;
  readonly url: string | null;
}

const LINK = /\[((?:\\.|[^\]\\\n])*)\]\((?:<([^<>\n]+)>|((?:[^()\s\\]|\\.|\([^()\s]*\))+))\)/gu;
const BARE = /<?(t3-thread:\/\/v2\/[^\s/<>()]+\/[^\s<>()]+)>?/gu;
// The same words as `formatComposerModelMention` writes.
const MODEL = /(?<![^\s,(["'“‘])model:([a-zA-Z][\w-]*)\/([^\s,"'”’]*[^\s,"'”’.;:!?)\]])/gu;
const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]+`/gu;
const THREAD = /^(?:t3-thread:\/\/v2|https:\/\/app\.t3\.codes\/threads)\/([^/]+)\/(.+)$/u;
const PULL_REQUEST = /\/(?:pull|pulls|merge_requests|pull-requests)\/\d+\/?$/u;

const plain = (label: string) =>
  label
    .replaceAll(/&#(\d+);/gu, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll(/\\([^\w\s])/gu, "$1");
const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
const threadOf = (href: string): ThreadRef | null => {
  const found = THREAD.exec(href);
  if (found === null) return null;
  const hosted = href.startsWith("https:");
  const [environmentId, threadId] = [found[1]!, found[2]!].map((id) => (hosted ? decoded(id) : id));
  return { environmentId: environmentId as EnvironmentId, threadId: threadId as ThreadId };
};

export function readReferences(text: string): ReadonlyArray<Reference> {
  const code = Array.from(
    text.matchAll(CODE),
    (match) => [match.index, match.index + match[0].length] as const,
  );
  const found: Array<Reference> = [];
  const add = (match: RegExpExecArray, rest: Omit<Reference, "start" | "end">) => {
    const start = match.index;
    const end = start + match[0].length;
    const taken = (from: number, to: number) => start < to && end > from;
    if (code.some(([from, to]) => taken(from, to))) return;
    if (found.some((other) => taken(other.start, other.end))) return;
    found.push({ start, end, ...rest });
  };
  for (const match of text.matchAll(LINK)) {
    const href = (match[2] ?? match[3])!;
    const label = plain(match[1]!);
    const thread = threadOf(href);
    if (thread) add(match, { kind: "thread", label, thread, url: null });
    else if (/^[a-z][a-z\d+.-]+:\/\//iu.test(href))
      add(match, {
        kind: PULL_REQUEST.test(href) ? "pull request" : "link",
        label,
        thread: null,
        url: href,
      });
    else add(match, { kind: "file", label, thread: null, url: null });
  }
  for (const match of text.matchAll(BARE))
    add(match, { kind: "thread", label: "", thread: threadOf(match[1]!), url: null });
  for (const match of text.matchAll(MODEL))
    add(match, { kind: "model", label: match[2]!, thread: null, url: null });
  return found.toSorted((left, right) => left.start - right.start);
}
