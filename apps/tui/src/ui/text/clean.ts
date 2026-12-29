/**
 * Makes text safe to draw. Control characters could command the terminal, and invisible or direction-changing ones
 * could make a command look like another one, so each of them becomes one visible cell.
 */
const CONTROL = String.raw`\0-\x1f\x7f-\x9f`;
const VARIANTS = String.raw`\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}`;
/** Everything Unicode draws as nothing, line separators, direction controls and halves of characters. */
const INVISIBLE =
  VARIANTS +
  String.raw`\u{ad}\u{34f}\u{61c}\u{115f}\u{1160}\u{17b4}\u{17b5}\u{180b}-\u{180f}\u{200b}-\u{200f}` +
  String.raw`\u{2028}-\u{202e}\u{2060}-\u{206f}\u{3164}\u{feff}\u{ffa0}\u{fff0}-\u{fffb}\u{d800}-\u{dfff}` +
  String.raw`\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}`;

const SUSPECT = new RegExp(String.raw`[${CONTROL}${INVISIBLE}\p{M}]`, "u");
const PARTS = new RegExp(
  [
    String.raw`(?<flag>\u{1f3f4}[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]{4,6}\u{e007f})`,
    String.raw`(?<pile>(?<=\p{M}{8})\p{M}+)`,
    String.raw`(?<loose>(?<![^\s${CONTROL}])(?![${INVISIBLE}])\p{M})`,
    String.raw`\r\n`,
    `[${CONTROL}${INVISIBLE}]`,
  ].join("|"),
  "gu",
);

const VARIANT = new RegExp(`^[${VARIANTS}]$`, "u");
/** What a variation selector may follow: symbols with an emoji form, keycaps, and scripts that have variants. */
const TAKES_VARIANT =
  /[#*0-9\p{Extended_Pictographic}\u{1000}-\u{109f}\u{1800}-\u{18af}\u{2200}-\u{22ff}\u{2e80}-\u{9fff}\u{f900}-\u{faff}\u{ff00}-\u{ffee}\u{20000}-\u{3ffff}]$/u;
/** Joiners shape letters in scripts from Hebrew on and glue emoji. Between Latin letters they only hide. */
const JOINS_AFTER = /[^\0-\u{58f}\u{2000}-\u{206f}]$/u;
const JOINS_BEFORE = /^[^\0-\u{58f}\u{2000}-\u{206f}]/u;
const JOINER = /^[\u{200c}\u{200d}]$/u;
/** Left behind by word processors and web pages, no threat but still worth seeing. */
const HARMLESS = /^[\u{ad}\u{200b}-\u{200d}\u{2060}\u{feff}\u{fe00}-\u{fe0f}]$/u;

const VISIBLE_HARMLESS = "·";
const VISIBLE_UNSAFE = "�";

function show(found: string, ...rest: ReadonlyArray<unknown>): string {
  const [offset, text, groups] = rest.slice(-3) as [number, string, Record<string, string>];
  if (groups.flag !== undefined) return found;
  if (groups.pile !== undefined) return VISIBLE_UNSAFE;
  if (groups.loose !== undefined) return `◌${found}`;
  if (found === "\t") return "  ";
  if (found === "\n" || found === "\r" || found === "\r\n") return " ";
  const code = found.codePointAt(0)!;
  if (code < 0x20) return String.fromCodePoint(0x2400 + code);
  if (code === 0x7f) return "␡";
  const before = text.slice(Math.max(0, offset - 2), offset);
  if (VARIANT.test(found) && TAKES_VARIANT.test(before)) return found;
  if (
    JOINER.test(found) &&
    JOINS_AFTER.test(before) &&
    JOINS_BEFORE.test(text.slice(offset + 1, offset + 3))
  )
    return found;
  return HARMLESS.test(found) ? VISIBLE_HARMLESS : VISIBLE_UNSAFE;
}

/** Letters of Western languages, arrows, lines, symbols, emoji, Chinese, Japanese and Korean: most text ends here, fast. */
function isHarmless(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd83c && code <= 0xd83e && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      i++;
      continue;
    }
    const fine =
      code < 0x300
        ? (code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code !== 0xad)
        : (code >= 0x2010 && code < 0x2028) ||
          (code >= 0x2030 && code < 0x2060) ||
          (code >= 0x2190 && code < 0x2c00) ||
          (code >= 0x3000 && code < 0x302a) ||
          (code >= 0x3030 && code < 0x3099) ||
          (code >= 0x309b && code < 0x3164) ||
          (code >= 0x3190 && code < 0xa4d0) ||
          (code >= 0xac00 && code < 0xd7a4);
    if (!fine) return false;
  }
  return true;
}

/** One line of text without control or misleading characters. Cleaning twice changes nothing. */
export function clean(text: string): string {
  if (isHarmless(text) || !SUSPECT.test(text)) return text;
  return text.replace(PARTS, show);
}
