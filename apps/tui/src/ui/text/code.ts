/**
 * Colours for code, one line at a time so that code which is still arriving costs only its new lines. The look needs
 * comments, keywords and strings (docs/design.md), so a small scanner is enough and nothing has to be loaded.
 */
import type { Span, Style } from "../types.ts";

interface Language {
  readonly keywords: ReadonlySet<string>;
  readonly line: ReadonlyArray<string>;
  readonly block: readonly [string, string] | null;
  /** Quotes that end with the line. */
  readonly quotes: string;
  /** Quotes that may span lines. */
  readonly long: ReadonlyArray<string>;
  readonly anyCase?: boolean;
}

/** What is still open at the end of a line: the text that will close it. */
export interface CodeState {
  readonly until: string;
  readonly ink: "comment" | "string";
}

const words = (text: string) => new Set(text.split(" "));
const C_LIKE = { line: ["//"], block: ["/*", "*/"], quotes: "\"'", long: [] } as const;
const HASH = { line: ["#"], block: null, quotes: "\"'", long: [] } as const;

const SCRIPT: Language = {
  ...C_LIKE,
  long: ["`"],
  keywords: words(
    "abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface keyof let namespace new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield",
  ),
};
const C: Language = {
  ...C_LIKE,
  keywords: words(
    "alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern final float for friend goto if inline int long mutable namespace new noexcept operator override private protected public return short signed sizeof static struct switch template this throw try typedef typename union unsigned using virtual void volatile while #include #define #ifdef #ifndef #endif #if #else #pragma",
  ),
};
const JVM: Language = {
  ...C_LIKE,
  long: ['"""'],
  keywords: words(
    "abstract as async await base boolean break by case catch class companion const continue data default defer do double else enum export extends extension final finally float for foreach from fun func get guard if implements import in init inner int interface internal is lateinit lazy let long match namespace native new object open operator out override package permits private protected protocol public readonly record return sealed set static struct super suspend switch synchronized this throw throws trait transient try typealias using val var virtual void volatile when where while with yield",
  ),
};
const SHELL: Language = {
  ...HASH,
  keywords: words(
    "case do done elif else esac exit export fi for function if in local return select set shift source then trap unset until while",
  ),
};
const DATA: Language = { ...HASH, keywords: new Set() };

const LANGUAGES: Record<string, Language> = {
  ts: SCRIPT,
  c: C,
  java: JVM,
  sh: SHELL,
  yaml: DATA,
  css: { ...C_LIKE, line: [], keywords: new Set() },
  json: { ...C_LIKE, quotes: '"', keywords: new Set() },
  html: { line: [], block: ["<!--", "-->"], quotes: "", long: [], keywords: new Set() },
  go: {
    ...C_LIKE,
    long: ["`"],
    keywords: words(
      "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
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
    ),
  },
  ruby: {
    ...HASH,
    keywords: words(
      "alias begin break case class def do else elsif end ensure for if in module next redo require rescue retry return self super then undef unless until when while yield",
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
const ADDED: Style = { ink: "added" };
const REMOVED: Style = { ink: "removed" };
const QUIET: Style = { ink: "quiet" };

const find = (name: string): Language | undefined => {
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
  return find(ending) === undefined ? "" : ending;
}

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
  const language = find(name);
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
  let open = state;
  if (open !== null) {
    const end = closeOf(text, 0, open.until);
    const style = open.ink === "comment" ? COMMENT : STRING;
    if (end < 0) return { spans: text === "" ? [] : [{ text, style }], state: open };
    mark(0, end, style);
    open = null;
  }
  const { block, line, long, quotes, keywords } = language;
  while (i < text.length) {
    const char = text[i]!;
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
    if (quotes.includes(char)) {
      const end = closeOf(text, i + 1, char);
      if (end > 0) mark(i, end, STRING);
      else i++;
      continue;
    }
    if (/[\w#$]/.test(char)) {
      const found = /^[#$]?\w*/.exec(text.slice(i))![0] || char;
      const known = keywords.has(language.anyCase ? found.toLowerCase() : found);
      if (known && text[i - 1] !== "." && text[i - 1] !== "-" && text[i + found.length] !== "-")
        mark(i, i + found.length, KEYWORD);
      else i += found.length;
      continue;
    }
    i++;
  }
  if (plain < text.length) spans.push({ text: text.slice(plain) });
  return { spans, state: open };
}
