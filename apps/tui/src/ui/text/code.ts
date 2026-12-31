/**
 * Colours for code, one line at a time so that code which is still arriving costs only its new lines. The look needs
 * comments, keywords, strings and numbers (docs/design.md), so a small scanner is enough and nothing has to be loaded.
 */
import type { Span, Style } from "../types.ts";

export interface Language {
  readonly keywords: ReadonlySet<string>;
  readonly line: ReadonlyArray<string>;
  readonly block: readonly [string, string] | null;
  /** Quotes that end with the line. */
  readonly quotes: string;
  /** Quotes that may span lines. */
  readonly long: ReadonlyArray<string>;
  readonly anyCase?: boolean;
  /** Has patterns between slashes. A quote in one must not open a string. */
  readonly patterns?: boolean;
  /** Mostly prose, where a number is no value. */
  readonly prose?: boolean;
}

/** What is still open at the end of a line: the text that will close it. */
export interface CodeState {
  readonly until: string;
  readonly ink: "comment" | "string";
}

/** Values that are words. They count as keywords in every language that has them. */
const VALUES = new Set(["true", "false", "null"]);
const words = (text: string, values: Iterable<string> = VALUES) =>
  new Set([...text.split(" "), ...values]);
const C_LIKE = { line: ["//"], block: ["/*", "*/"], quotes: "\"'", long: [] } as const;
const HASH = { line: ["#"], block: null, quotes: "\"'", long: [] } as const;

const SCRIPT: Language = {
  ...C_LIKE,
  patterns: true,
  long: ["`"],
  keywords: words(
    "abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield",
  ),
};
const C: Language = {
  ...C_LIKE,
  keywords: words(
    "alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern final float for friend goto if inline int long mutable namespace new noexcept operator override private protected public return short signed sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while #include #define #ifdef #ifndef #endif #if #else #pragma",
    [...VALUES, "NULL", "nullptr"],
  ),
};
const JVM: Language = {
  ...C_LIKE,
  long: ['"""'],
  keywords: words(
    "abstract as async await base boolean break by case catch class companion const continue data default defer do double else enum export extends extension final finally float for foreach from fun func get guard if implements import in init inner int interface internal is lateinit lazy let long match namespace native new object open operator out override package permits private protected protocol public readonly record return sealed set static struct super suspend switch synchronized this throw throws trait transient try typealias using val var virtual void volatile when where while with yield",
    [...VALUES, "nil"],
  ),
};
const SHELL: Language = {
  ...HASH,
  keywords: words(
    "case do done elif else esac exit export fi for function if in local return select set shift source then trap unset until while",
  ),
};
const DATA: Language = { ...HASH, keywords: VALUES };

const LANGUAGES: Record<string, Language> = {
  ts: SCRIPT,
  c: C,
  java: JVM,
  sh: SHELL,
  yaml: DATA,
  css: { ...C_LIKE, line: [], keywords: new Set() },
  json: { ...C_LIKE, quotes: '"', keywords: VALUES },
  html: {
    line: [],
    block: ["<!--", "-->"],
    quotes: "",
    long: [],
    keywords: new Set(),
    prose: true,
  },
  go: {
    ...C_LIKE,
    long: ["`"],
    keywords: words(
      "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
      ["true", "false", "nil"],
    ),
  },
  rust: {
    ...C_LIKE,
    quotes: '"',
    keywords: words(
      "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while",
    ),
  },
  py: {
    ...HASH,
    long: ['"""', "'''"],
    keywords: words(
      "and as assert async await break class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield",
      ["True", "False", "None"],
    ),
  },
  ruby: {
    ...HASH,
    keywords: words(
      "alias begin break case class def do else elsif end ensure for if in module next redo require rescue retry return self super then undef unless until when while yield",
      ["true", "false", "nil"],
    ),
  },
  sql: {
    line: ["--"],
    block: ["/*", "*/"],
    quotes: "'",
    long: [],
    anyCase: true,
    keywords: words(
      "add all alter and as asc begin between by cascade case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then transaction union unique update using values view when where with",
    ),
  },
  lua: {
    line: ["--"],
    block: ["--[[", "]]"],
    quotes: "\"'",
    long: [],
    keywords: words(
      "and break do else elseif end for function goto if in local not or repeat return then until while",
      ["true", "false", "nil"],
    ),
  },
  php: { ...JVM, line: ["//", "#"], long: [] },
};

const ALIASES: Record<string, string> = Object.fromEntries(
  Object.entries({
    ts: "tsx js jsx mjs cjs mts cts typescript javascript typescriptreact javascriptreact vue svelte astro",
    c: "h cc cpp cxx hpp hh c++ objc m mm glsl wgsl hlsl",
    java: "kt kts kotlin swift cs csharp scala dart groovy gradle proto",
    sh: "bash zsh shell fish console shellscript dockerfile docker make makefile just",
    yaml: "yml toml ini conf cfg env properties nix tf hcl terraform editorconfig gitignore",
    css: "scss less sass",
    json: "jsonc json5",
    html: "xml svg htm xhtml md markdown mdx plist",
    rust: "rs",
    py: "python python3 pyi",
    ruby: "rb",
    sql: "psql sqlite mysql postgres postgresql",
    go: "golang",
  }).flatMap(([name, aliases]) => aliases.split(" ").map((alias) => [alias, name])),
);

const COMMENT: Style = { ink: "comment" };
const KEYWORD: Style = { ink: "keyword" };
const STRING: Style = { ink: "string" };
const NUMBER: Style = { ink: "number" };
const ADDED: Style = { ink: "added" };
const REMOVED: Style = { ink: "removed" };
const QUIET: Style = { ink: "quiet" };

export const languageNamed = (name: string): Language | undefined => {
  const key = name.toLowerCase();
  return Object.hasOwn(LANGUAGES, key)
    ? LANGUAGES[key]
    : Object.hasOwn(ALIASES, key)
      ? LANGUAGES[ALIASES[key]!]
      : undefined;
};

/** The language of a file, for `highlight`. Empty if its ending says nothing. */
export function languageOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const ending = name.slice(name.lastIndexOf(".") + 1);
  return languageNamed(ending) === undefined ? "" : ending;
}

const WORD = /[#$]?\w*/y;
const isWord = (char: string) =>
  (char >= "a" && char <= "z") ||
  (char >= "A" && char <= "Z") ||
  (char >= "0" && char <= "9") ||
  char === "_" ||
  char === "$" ||
  char === "#";
/** What comments and strings of a language begin with, so that all else is passed over quickly. */
const known = new WeakMap<Language, ReadonlySet<string>>();
function signsOf(language: Language): ReadonlySet<string> {
  const { block, line, long, quotes } = language;
  const signs =
    known.get(language) ??
    new Set([...quotes, ...[block?.[0] ?? "", ...line, ...long].map((start) => start[0] ?? "")]);
  known.set(language, signs);
  return signs;
}
/** `0xff`, `180_000`, `1.5e3`, `12px`, `50ms`, `10n`, `1.4.0` */
const NUMERAL =
  /0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)*(?:[eE][+-]?\d+)?(?:n|[uif](?:8|16|32|64|128|size)?|px|r?em|v[hw]|fr|deg|m?s|[mhdlLF]|[kKMGT]i?[bB]?)?/y;
const at = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};
const PATTERN = /\/(?:\\.|\[(?:\\.|[^\\\]])*\]|[^\\/[])+\/[a-z]*/y;
/** Behind one of these a slash begins a pattern, behind a value it divides. */
const WANTS_VALUE = /(?:^|[=([{,;:?!&|+*%~^>-]|\b(?:return|typeof|case|in|of|yield|await))\s*$/;

/** What may stand in front of a string, such as `f"` in Python or `L"` in C. */
const PREFIX = /(?:^|[^\p{L}\p{N}_])[a-zA-Z]{1,2}$/u;
/** The sign in `don't` opens nothing. */
const isQuote = (text: string, index: number) =>
  index === 0 ||
  !/[\p{L}\p{N}_]/u.test(text[index - 1]!) ||
  PREFIX.test(text.slice(Math.max(0, index - 3), index));

/** The end of a string that began before `from`, or -1. A backslash hides the next character. */
function closeOf(text: string, from: number, until: string): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\" && until !== "*/" && until !== "-->") i++;
    else if (text.startsWith(until, i)) return i + until.length;
  }
  return -1;
}

/** The spans of one line and what is open behind it. */
export function highlight(
  text: string,
  name: string,
  state: CodeState | null = null,
): { readonly spans: ReadonlyArray<Span>; readonly state: CodeState | null } {
  if (/^(?:diff|patch)$/i.test(name)) {
    const style = /^(?:\+\+\+|---|diff |index )/.test(text)
      ? QUIET
      : { "+": ADDED, "-": REMOVED, "@": QUIET }[text[0] ?? ""];
    return { spans: style ? [{ text, style }] : [{ text }], state: null };
  }
  const language = languageNamed(name);
  if (language === undefined || text.length > 2000) return { spans: [{ text }], state };
  const spans: Array<Span> = [];
  let plain = 0;
  let i = 0;
  const mark = (from: number, to: number, style: Style) => {
    if (from > plain) spans.push({ text: text.slice(plain, from) });
    spans.push({ text: text.slice(from, to), style });
    plain = to;
    i = to;
  };
  const { block, line, long, quotes, keywords, prose } = language;
  /** Both read what begins at `from`, mark it and say where it ends. */
  const word = (from: number): number => {
    const found = at(WORD, text, from)![0];
    const end = from + found.length;
    const known = keywords.has(language.anyCase ? found.toLowerCase() : found);
    if (known && text[from - 1] !== "." && text[from - 1] !== "-" && text[end] !== "-")
      mark(from, end, KEYWORD);
    return end;
  };
  const numeral = (from: number): number => {
    const end = from + at(NUMERAL, text, from)![0].length;
    // Not the first letters of a hash, or a date that goes on in letters.
    if (prose || (end < text.length && isWord(text[end]!)))
      return from + at(WORD, text, from)![0].length;
    mark(from, end, NUMBER);
    return end;
  };
  let open = state;
  if (open !== null) {
    const end = closeOf(text, 0, open.until);
    const style = open.ink === "comment" ? COMMENT : STRING;
    if (end < 0) return { spans: text === "" ? [] : [{ text, style }], state: open };
    mark(0, end, style);
    open = null;
  }
  const signs = signsOf(language);
  while (i < text.length) {
    const char = text[i]!;
    // Most of a line is words, spaces and brackets, and they begin nothing.
    if (!signs.has(char)) {
      const isDigit = char >= "0" && char <= "9";
      if (isDigit || isWord(char)) i = isDigit ? numeral(i) : word(i);
      else i++;
      continue;
    }
    if (block !== null && text.startsWith(block[0], i)) {
      const end = closeOf(text, i + block[0].length, block[1]);
      mark(i, end < 0 ? text.length : end, COMMENT);
      if (end < 0) open = { until: block[1], ink: "comment" };
      continue;
    }
    const comment = line.find((start) => text.startsWith(start, i));
    if (comment !== undefined && (comment !== "#" || i === 0 || /\s/.test(text[i - 1]!))) {
      mark(i, text.length, COMMENT);
      continue;
    }
    const quote = long.find((start) => text.startsWith(start, i));
    if (quote !== undefined) {
      const end = closeOf(text, i + quote.length, quote);
      mark(i, end < 0 ? text.length : end, STRING);
      if (end < 0) open = { until: quote, ink: "string" };
      continue;
    }
    if (quotes.includes(char) && isQuote(text, i)) {
      const end = closeOf(text, i + 1, char);
      if (end > 0) mark(i, end, STRING);
      else i++;
      continue;
    }
    if (char === "/" && language.patterns && WANTS_VALUE.test(text.slice(0, i))) {
      i += at(PATTERN, text, i)?.[0].length ?? 1;
      continue;
    }
    // `#` begins a comment, a colour or `#define`, `-` a comment or a minus.
    if (isWord(char)) i = word(i);
    else i++;
  }
  if (plain < text.length) spans.push({ text: text.slice(plain) });
  return { spans, state: open };
}
