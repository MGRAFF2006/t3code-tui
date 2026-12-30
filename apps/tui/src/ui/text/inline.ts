/** The inside of a Markdown paragraph: emphasis, code, links. Follows CommonMark and GitHub where text can tell. */
import type { Span, Style } from "../types.ts";

export interface InlineOptions {
  /** Link targets by lower-case label. */
  readonly references?: ReadonlyMap<string, string>;
  /** A line break in the source stays one. */
  readonly breaks?: boolean;
  /** Text is still arriving at the end: what is open there counts as closed, so nothing jumps when it closes. */
  readonly open?: boolean;
  /** Writes the address behind a link, for terminals that cannot open links. */
  readonly addresses?: boolean;
  /** A formula as text, or null to leave it as it was written. */
  readonly formula?: (tex: string) => string | null;
  readonly style?: Style;
}

const BOLD = 1;
const ITALIC = 2;
const STRIKE = 4;

interface Piece {
  text: string;
  flags: number;
  readonly code?: boolean;
  readonly quiet?: boolean;
  link: string | undefined;
  /** Of an emphasis mark that may still find its partner. */
  mark?: { left: number; readonly run: number; readonly opens: boolean; readonly closes: boolean };
}

const UNICODE_PUNCTUATION = /[\p{P}\p{S}]/u;
const isPunctuation = (char: string) =>
  char < "\x7f" ? ESCAPABLE.test(char) : UNICODE_PUNCTUATION.test(char);
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const CJK = /[\u{2e80}-\u{a4cf}\u{ac00}-\u{d7a3}\u{f900}-\u{faff}\u{ff00}-\u{ffef}]/u;
const ENTITY = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|(\w{2,8}));/y;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  hellip: "…",
  mdash: String.fromCodePoint(0x2014),
  ndash: "–",
  rarr: "→",
  larr: "←",
  times: "×",
};
const BARE_LINK = /(?:https?:\/\/|www\.)[^\s<]+/iy;
const ANGLE_LINK = /<((?:https?|mailto|ftp):[^\s<>]*|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/iy;
const TAG = /<\/?([a-z][a-z\d-]*)(?:\s[^<>]*)?\/?>|<!--[\s\S]*?-->/iy;
/** Tags that only shape text. Others are shown, because they may be what the text is about. */
const SHAPING = new Set(
  "a b br center code details div em h1 h2 h3 i kbd p picture s small source span strong sub summary sup u".split(
    " ",
  ),
);
const DESTINATION =
  /\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/y;
const SPECIAL = /[\\`*_~[\]!&<\n$]|https?:\/\/|www\./gi;
/** Where T3's web client reads a formula: no space inside the signs, no digit behind them, no code in it. */
const FORMULA =
  /(?:\$\$(?![\s$])((?:\\[^\n]|[^\\$`\n]|\n(?!\n))*?(?:\\\S|[^\s\\$`]))\$\$|\$(?![\s,$])((?:\\[^\n]|[^\\$`\n])*?(?:\\\S|[^\s\\$`]))\$)(?![\d$])/y;
/** What may stand around one. In `$a/$b`, `x$|y$` and `${a}` the signs are not those of a formula. */
const BEFORE_FORMULA = /[\s([*"'\u{201c}\u{201e}\u{ab}\u{2018}\u{201a}\u{2013}\u{2014}-]/u;
const BEHIND_FORMULA =
  /[\s)\].,;:!?*"'\u{201d}\u{201c}\u{bb}\u{2019}\u{2018}\u{2026}\u{2013}\u{2014}-]/u;

const at = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};

/** The end of a bare address: closing punctuation and brackets without a partner belong to the sentence. */
function trimAddress(address: string): string {
  let end = address.length;
  for (;;) {
    const last = address[end - 1]!;
    const body = address.slice(0, end);
    if (/[?!.,:;*_~'"\u{3001}\u{3002}\u{ff0c}\u{300d}\u{ff09}]/u.test(last)) end--;
    else if (last === ")" && body.split(")").length > body.split("(").length) end--;
    else return body;
  }
}

/** No one writes longer names for a link, and looking further for every bracket would take for ever. */
const LONGEST_LABEL = 1000;

function closingBracket(text: string, from: number): number {
  let depth = 0;
  const end = Math.min(text.length, from + LONGEST_LABEL);
  for (let i = from; i < end; i++) {
    const char = text[i];
    if (char === "\\") i++;
    else if (char === "`") {
      const run = /`+/y;
      run.lastIndex = i;
      const ticks = run.exec(text)![0];
      const close = text.indexOf(ticks, i + ticks.length);
      i = (close < 0 ? i : close) + ticks.length - 1;
    } else if (char === "[") depth++;
    else if (char === "]" && --depth === 0) return i;
  }
  return -1;
}

/** The formula at a dollar sign. `tex` is null where it may be something else, and then it stays as it was written. */
function formulaAt(
  text: string,
  start: number,
  open: boolean,
): { readonly source: string; readonly tex: string | null } | null {
  if (text[start - 1] === "$" && text[start - 2] !== "\\") return null;
  const found = at(FORMULA, text, start);
  if (!found) return null;
  const [source] = found;
  const tex = found[1] ?? found[2]!;
  if (tex.includes("://")) return null;
  const end = start + source.length;
  // `[routes/$id](address)` behind a price is a link.
  if (found[2] !== undefined && tex.includes("[") !== tex.includes("]"))
    if (text.indexOf("](", start) >= 0) return null;
  if (found[2] !== undefined && /^[^[]*\]\(/u.test(tex)) return null;
  const before = text[start - 1] ?? " ";
  const behind = text[end] ?? " ";
  const isSure =
    (BEFORE_FORMULA.test(before) || CJK.test(before)) &&
    (BEHIND_FORMULA.test(behind) || CJK.test(behind)) &&
    // While text still arrives, a letter can follow.
    !(open && end === text.length) &&
    !/^\{\w|\]\(/u.test(tex);
  return { source, tex: isSure ? tex : null };
}

const isWeb = (address: string) => /^(?:https?|mailto|ftp):/i.test(address);

const imageOf = (name: string) => ({
  text: name === "" ? "[Image]" : `[Image: ${name}]`,
  quiet: true,
});

function scan(text: string, options: InlineOptions, inLink: boolean): Array<Piece> {
  const pieces: Array<Piece> = [];
  let pending = "";
  const push = (piece: Omit<Piece, "flags" | "link"> & { link?: string | undefined }) => {
    if (pending !== "") pieces.push({ text: pending, flags: 0, link: undefined });
    pending = "";
    pieces.push({ flags: 0, link: undefined, ...piece });
  };
  let i = 0;
  while (i < text.length) {
    SPECIAL.lastIndex = i;
    const found = SPECIAL.exec(text);
    if (found === null) {
      pending += text.slice(i);
      break;
    }
    pending += text.slice(i, found.index);
    i = found.index;
    const char = text[i]!;
    if (char === "$") {
      const found = formulaAt(text, i, options.open === true);
      const shown = found?.tex == null ? null : options.formula?.(found.tex);
      // As it was written, or its stars and lines would be taken for Markdown.
      push({ text: shown ?? found?.source.replaceAll("\n", " ") ?? char });
      i += found?.source.length ?? 1;
    } else if (char === "\\") {
      const next = text[i + 1];
      if (next === "\n") push({ text: "\n" });
      else if (next !== undefined && ESCAPABLE.test(next)) pending += next;
      else {
        pending += char;
        i++;
        continue;
      }
      i += 2;
    } else if (char === "\n") {
      const hard = options.breaks === true || pending.endsWith("  ");
      pending = pending.trimEnd();
      if (hard) push({ text: "\n" });
      else if (pending !== "" || pieces.at(-1)?.text !== "\n") pending += " ";
      i++;
      while (text[i] === " ") i++;
    } else if (char === "`") {
      let end = i;
      while (text[end] === "`") end++;
      const ticks = text.slice(i, end);
      let close = text.indexOf(ticks, end);
      while (close >= 0 && (text[close + ticks.length] === "`" || text[close - 1] === "`")) {
        while (text[close] === "`") close++;
        close = text.indexOf(ticks, close);
      }
      if (close < 0 && options.open !== true) {
        pending += ticks;
        i = end;
        continue;
      }
      let code = text.slice(end, close < 0 ? undefined : close).replaceAll("\n", " ");
      if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1);
      if (code !== "" || close >= 0) push({ text: `\`${code}${close < 0 ? "" : "`"}`, code: true });
      i = close < 0 ? text.length : close + ticks.length;
    } else if (char === "*" || char === "_" || char === "~") {
      let end = i;
      while (text[end] === char) end++;
      const run = end - i;
      const before = i === 0 ? " " : text.slice(Math.max(0, i - 2), i).replace(/^.*(?=.$)/su, "");
      const after = end >= text.length ? " " : String.fromCodePoint(text.codePointAt(end)!);
      if (char === "~" && run !== 2) {
        pending += text.slice(i, end);
        i = end;
        continue;
      }
      const [spaceBefore, spaceAfter] = [/\s/.test(before), /\s/.test(after)];
      const [markBefore, markAfter] = [isPunctuation(before), isPunctuation(after)];
      const left = !spaceAfter && (!markAfter || spaceBefore || markBefore || CJK.test(before));
      const right = !spaceBefore && (!markBefore || spaceAfter || markAfter || CJK.test(after));
      push({
        text: text.slice(i, end),
        mark: {
          left: run,
          run,
          opens: char === "_" ? left && (!right || markBefore) : left,
          closes: char === "_" ? right && (!left || markAfter) : right,
        },
      });
      i = end;
    } else if (char === "[" || (char === "!" && text[i + 1] === "[")) {
      const image = char === "!";
      const from = image ? i + 1 : i;
      const close = closingBracket(text, from);
      const label = close < 0 ? "" : text.slice(from + 1, close);
      let target: string | undefined;
      let end = close + 1;
      if (close >= 0 && text[end] === "(") {
        const destination = at(DESTINATION, text, end);
        if (destination !== null) {
          target = (destination[1] ?? destination[2] ?? "").replace(/\\([!-/:-@[-`{-~])/g, "$1");
          end += destination[0].length;
        } else if (options.open === true && !text.slice(end).includes(")")) {
          target = "";
          end = text.length;
        }
      } else if (close >= 0) {
        const second = text[end] === "[" ? closingBracket(text, end) : -1;
        const name = second > end + 1 ? text.slice(end + 1, second) : label;
        target = options.references?.get(name.toLowerCase().replace(/\s+/g, " "));
        if (second >= 0) end = second + 1;
      }
      if (target === undefined || (inLink && !image)) {
        pending += image ? "![" : "[";
        i = from + 1;
        continue;
      }
      if (image) push({ ...imageOf(label), link: target });
      else {
        push({ text: "" });
        const inner = scan(label === "" ? target : label, options, true);
        match(inner, false);
        for (const piece of inner) {
          piece.link = target;
          delete piece.mark;
          pieces.push(piece);
        }
        if (options.addresses === true && isWeb(target) && target !== label)
          push({ text: ` (${target})`, quiet: true });
      }
      i = end;
    } else if (char === "&") {
      const entity = at(ENTITY, text, i);
      const code = entity?.[1] ?? (entity?.[2] && String(Number.parseInt(entity[2], 16)));
      const value =
        code !== undefined && code !== ""
          ? Number(code) > 0 && Number(code) < 0x110000
            ? String.fromCodePoint(Number(code))
            : "�"
          : ENTITIES[entity?.[3] ?? ""];
      pending += value ?? char;
      i += value === undefined ? 1 : entity![0].length;
    } else if (char === "<") {
      const link = inLink ? null : at(ANGLE_LINK, text, i);
      const tag = link === null ? at(TAG, text, i) : null;
      const name = tag?.[1]?.toLowerCase();
      if (link !== null) {
        const address = link[1]!;
        push({ text: address, link: address.includes(":") ? address : `mailto:${address}` });
        i += link[0].length;
      } else if (tag !== null && (name === undefined || SHAPING.has(name))) {
        if (name === "br") push({ text: "\n" });
        i += tag[0].length;
      } else if (tag !== null) {
        const alt = /\salt=(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
        const source = /\ssrc=["']?([^"'\s>]+)/i.exec(tag[0])?.[1];
        if (name === "img") push({ ...imageOf(alt?.[1] ?? alt?.[2] ?? ""), link: source });
        else pending += tag[0];
        i += tag[0].length;
      } else {
        pending += char;
        i++;
      }
    } else if (/^[hw]/i.test(char)) {
      const link =
        inLink || /[\p{L}\p{N}]$/u.test(pending.slice(-2)) ? null : at(BARE_LINK, text, i);
      const address = link === null ? "" : trimAddress(link[0]);
      if (address.length > found[0].length) {
        push({ text: address, link: /^www/i.test(address) ? `https://${address}` : address });
        i += address.length;
      } else {
        pending += found[0];
        i += found[0].length;
      }
    } else {
      pending += char;
      i++;
    }
  }
  if (pending !== "") pieces.push({ text: pending, flags: 0, link: undefined });
  return pieces;
}

/** Pairs emphasis marks (CommonMark, "process emphasis"). Marks without a partner stay text. */
function match(pieces: Array<Piece>, open: boolean): void {
  const flag = (from: number, to: number, value: number) => {
    for (let k = from + 1; k < to; k++) pieces[k]!.flags |= value;
  };
  const openers: Array<number> = [];
  for (let i = 0; i < pieces.length; i++) {
    const closer = pieces[i]!;
    const mark = closer.mark;
    if (mark === undefined) continue;
    while (mark.closes && mark.left > 0) {
      let k = openers.length - 1;
      for (; k >= 0; k--) {
        const opener = pieces[openers[k]!]!;
        if (opener.text[0] !== closer.text[0]) continue;
        const either = opener.mark!.closes || mark.opens;
        const odd = (opener.mark!.run + mark.run) % 3 === 0 && mark.run % 3 !== 0;
        if (!(either && odd && closer.text[0] !== "~")) break;
      }
      if (k < 0) break;
      const index = openers[k]!;
      const opener = pieces[index]!.mark!;
      const both = opener.left >= 2 && mark.left >= 2 ? 2 : 1;
      flag(index, i, closer.text[0] === "~" ? STRIKE : both === 2 ? BOLD : ITALIC);
      opener.left -= both;
      mark.left -= both;
      openers.length = opener.left > 0 ? k + 1 : k;
    }
    if (mark.opens && mark.left > 0 && openers.length < 200) openers.push(i);
  }
  if (open) {
    for (const index of openers) {
      const { mark, text } = pieces[index]!;
      if (mark!.left < 2 || text[0] === "_") continue;
      flag(index, pieces.length, text[0] === "~" ? STRIKE : BOLD);
      mark!.left = 0;
    }
    const last = pieces.at(-1)?.mark;
    if (last !== undefined) last.left = 0;
  }
  for (const piece of pieces)
    if (piece.mark !== undefined) piece.text = piece.text.slice(0, piece.mark.left);
}

const styles = new Map<string, Style>();

/** Equal looks share one object, so that neighbours with the same look become one span. */
function styleOf(piece: Piece, base: Style | undefined, baseKey: string): Style | undefined {
  if (piece.flags === 0 && !piece.code && !piece.quiet && piece.link === undefined) return base;
  const key = `${baseKey}|${piece.flags}|${piece.code ? 1 : 0}${piece.quiet ? 1 : 0}|${piece.link ?? ""}`;
  let style = styles.get(key);
  if (style === undefined) {
    if (styles.size > 5000) styles.clear();
    style = {
      ...base,
      ...(piece.flags & BOLD && { bold: true }),
      ...(piece.flags & ITALIC && { italic: true }),
      ...(piece.flags & STRIKE && { strike: true }),
      ...(piece.code && base?.ink === undefined && { ink: "code" as const }),
      ...(piece.quiet && { ink: "quiet" as const }),
      ...(piece.link !== undefined && !piece.quiet && { underline: true }),
      ...(piece.link !== undefined && isWeb(piece.link) && { link: piece.link }),
    };
    styles.set(key, style);
  }
  return style;
}

/** Styled text, with "\n" where a new row begins. */
export function parseInline(text: string, options: InlineOptions = {}): Array<Span> {
  const pieces = scan(text.trimEnd(), options, false);
  match(pieces, options.open === true);
  const { style: base } = options;
  const baseKey = base === undefined ? "" : JSON.stringify(base);
  const spans: Array<{ text: string; style?: Style }> = [];
  for (const piece of pieces) {
    if (piece.text === "") continue;
    const style = styleOf(piece, base, baseKey);
    const last = spans.at(-1);
    if (last !== undefined && last.style === style) last.text += piece.text;
    else spans.push(style === undefined ? { text: piece.text } : { text: piece.text, style });
  }
  return spans;
}
