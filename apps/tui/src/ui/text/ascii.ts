/** What a terminal without UTF-8 gets: one or two plain characters in place of each, so that no column moves. */
const FALLBACK: Record<string, string> = {
  "●": "*",
  "✓": "+",
  "◷": "@",
  "✗": "x",
  "◌": "~",
  "▲": "^",
  "≡": "=",
  "✎": "&",
  "○": "o",
  "▸": ">",
  "▾": "v",
  "❯": ">",
  "▎": "|",
  "│": "|",
  "─": "-",
  "━": "=",
  "↑": "^",
  "↓": "v",
  "↪": ">",
  "…": "~",
  "−": "-",
  "±": "+",
  "·": ".",
  "•": "*",
  "–": "-",
  [String.fromCodePoint(0x2014)]: "-",
  "„": '"',
  "“": '"',
  "”": '"',
  "‘": "'",
  "’": "'",
  "‹": "<",
  "›": ">",
  "«": "<",
  "»": ">",
  "×": "x",
  "→": ">",
  "←": "<",
  ß: "s",
};

export function toAscii(glyph: string, width: number): string {
  const known = FALLBACK[glyph];
  if (known !== undefined) return known;
  const base = glyph.normalize("NFKD").charAt(0);
  return width === 1 && base >= " " && base <= "~" ? base : "?".repeat(width);
}
