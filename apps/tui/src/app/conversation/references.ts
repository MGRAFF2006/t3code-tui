/** Threads, models and pull requests that a message names. In the box each is one piece. */
import { readReferences, type Reference } from "../../client/areas/suggest/references.ts";
import { type Document, join, ofPiece, type Piece } from "../../ui/editor/document.ts";

/** Files have their own pieces, and other links are words like any. */
const isNamed = ({ kind }: Reference) =>
  kind === "thread" || kind === "model" || kind === "pull request";
const words = ({ kind, label }: Reference) =>
  kind === "pull request" ? label : `@${label === "" ? "thread" : label}`;

/** Puts a piece for each thing found, and makes what stands between them with `rest`. */
export function withCuts<Found>(
  text: string,
  rest: (text: string) => Document,
  found: Iterable<Found>,
  cut: (found: Found) => { readonly start: number; readonly piece: Piece },
): Document {
  let at = 0;
  const made: Array<Document> = [];
  for (const each of found) {
    const { start, piece } = cut(each);
    if (start > at) made.push(rest(text.slice(at, start)));
    made.push(ofPiece(piece));
    at = start + piece.text.length;
  }
  return made.length === 0 ? rest(text) : join(...made, rest(text.slice(at)));
}

/** T3 writes a secret for the agent like this. Where it lies is for the agent, its name is for people. */
const SECRET =
  /\b([A-Za-z_]\w{0,63}) \(saved in `[^`\r\n]+[\\/]secrets[\\/]files[\\/][0-9a-f]{32}`; read it inside commands and never print it\)/gu;
const secret = (name: string) => `[${name}, secret]`;
export const readableSecrets = (text: string): string =>
  text.includes("never print it)") ? text.replace(SECRET, (_, name: string) => secret(name)) : text;
export const withSecrets = (text: string, rest: (text: string) => Document): Document =>
  text.includes("never print it)")
    ? withCuts(text, rest, text.matchAll(SECRET), ({ 0: source, 1: name = "", index }) => ({
        start: index,
        piece: { id: `secret:${source}`, kind: "secret", label: secret(name), text: source },
      }))
    : rest(text);

const namedIn = (text: string) =>
  text.includes("](") || text.includes("model:") || text.includes("t3-thread:")
    ? readReferences(text).filter(isNamed)
    : [];

export const withReferences = (text: string, rest: (text: string) => Document): Document =>
  withCuts(text, rest, namedIn(text), (reference) => {
    const { start, end, kind } = reference;
    const source = text.slice(start, end);
    return {
      start,
      piece: { id: `${kind}:${source}`, kind, label: words(reference), text: source },
    };
  });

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
