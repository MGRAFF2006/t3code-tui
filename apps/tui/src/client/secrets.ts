/** Takes out of a text what is a key, and what could change how a terminal shows it. Pure. */
const HOME = /(?:\/home|\/Users|[A-Za-z]:\\Users)[\\/][^\\/\s"'`:]+/gu;
/** Keys, tokens and passwords, by their name, their usual prefixes, or because they stand in an address. */
const SECRETS: ReadonlyArray<readonly [RegExp, string]> = [
  // The key of a webhook is a part of its path.
  [/(\/hooks\/)[^\s"'`<>)]+/gu, "$1…"],
  [/\b(\w+:\/\/)[^\s/@]+@/gu, "$1…@"],
  [
    /\b((?:[\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|credential)[\w-]*)["']?\s*[=:]\s*["']?)(?:bearer\s+)?[^\s"'&,;]+/giu,
    "$1…",
  ],
  [/\bbearer\s+[\w.~+/-]+=*/giu, "Bearer …"],
  [/\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|glpat|xox[abprs]|npm|AKIA)[-_]?[\w-]{12,}/gu, "…"],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/gu, "…"],
  [/[?&#][^\s"'`]*/gu, ""],
];

/** Text of a server or an error, fit for a file or a report that somebody else may read. */
export const withoutSecrets = (text: string): string =>
  SECRETS.reduce((left, [pattern, by]) => left.replace(pattern, by), text.replace(HOME, "~"));

/** Control characters and those that turn the direction of a line, written out. Lines and tabs stay. */
export const plainly = (text: string): string =>
  text.replace(
    /[\0-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu,
    (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`,
  );
