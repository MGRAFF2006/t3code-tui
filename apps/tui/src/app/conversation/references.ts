/** Threads, models and pull requests that a message names. In the box each is one piece. */
import { readReferences, type Reference } from "../../client/areas/suggest/references.ts";
import { type Document, join, ofPiece } from "../../ui/editor/document.ts";

/** Files have their own pieces, and other links are words like any. */
const isNamed = ({ kind }: Reference) =>
  kind === "thread" || kind === "model" || kind === "pull request";
const words = ({ kind, label }: Reference) =>
  kind === "pull request" ? label : `@${label === "" ? "thread" : label}`;

const namedIn = (text: string) =>
  text.includes("](") || text.includes("model:") || text.includes("t3-thread:")
    ? readReferences(text).filter(isNamed)
    : [];

export function withReferences(text: string, rest: (text: string) => Document): Document {
  let at = 0;
  const made: Array<Document> = [];
  for (const reference of namedIn(text)) {
    const { start, end, kind } = reference;
    const source = text.slice(start, end);
    if (start > at) made.push(rest(text.slice(at, start)));
    made.push(ofPiece({ id: `${kind}:${source}`, kind, label: words(reference), text: source }));
    at = end;
  }
  return at === 0 ? rest(text) : join(...made, rest(text.slice(at)));
}

/** The same for reading. A pull request stays a link, which terminals can open. */
export const readableReferences = (text: string): string =>
  namedIn(text)
    .filter(({ kind }) => kind !== "pull request")
    .reduceRight(
      (whole, reference) =>
        whole.slice(0, reference.start) + words(reference) + whole.slice(reference.end),
      text,
    );

export const threadsNamed = (text: string) =>
  namedIn(text).flatMap(({ thread, label }) => (thread === null ? [] : [{ thread, label }]));

const PULL =
  /^https?:\/\/[^/]+\/(.+?)\/(?:-\/)?(?:pull|pulls|merge_requests|pull-requests)\/(\d+)/u;
export const pullsNamed = (text: string) =>
  namedIn(text).flatMap(({ kind, url, label }) => {
    const [, repository, number] = (kind === "pull request" && url && PULL.exec(url)) || [];
    return url && repository && number ? [{ url, repository, number: Number(number), label }] : [];
  });
