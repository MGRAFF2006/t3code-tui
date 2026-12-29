/** Our symbols by meaning. A Nerd Font swaps them one for one in the same cell (docs/design.md, "The look"). */
import type { Ink, Span, Style } from "./types.ts";

export const SYMBOLS = {
  working: "●",
  done: "✓",
  input: "?",
  approval: "!",
  woke: "◷",
  running: "$",
  failed: "✗",
  waiting: "◌",
  limited: "▲",
  plan: "≡",
  draft: "✎",
  offline: "○",
  closed: "▸",
  open: "▾",
  prompt: "❯",
  bar: "▎",
  changed: "±",
  wrapped: "↪",
  more: "…",
} as const;

export type SymbolName = keyof typeof SYMBOLS;

const NERD: Partial<Record<string, number>> = {
  [SYMBOLS.working]: 0xf111,
  [SYMBOLS.done]: 0xf00c,
  [SYMBOLS.input]: 0xf128,
  [SYMBOLS.approval]: 0xf132,
  [SYMBOLS.woke]: 0xf017,
  [SYMBOLS.running]: 0xf120,
  [SYMBOLS.failed]: 0xf00d,
  [SYMBOLS.waiting]: 0xf252,
  [SYMBOLS.limited]: 0xf071,
  [SYMBOLS.plan]: 0xf0ae,
  [SYMBOLS.draft]: 0xf040,
  [SYMBOLS.offline]: 0xf127,
};

const INK: Partial<Record<SymbolName, Ink>> = {
  working: "working",
  done: "done",
  input: "needs",
  approval: "needs",
  plan: "needs",
  woke: "woke",
  limited: "woke",
  running: "running",
  failed: "failed",
  waiting: "quiet",
  draft: "quiet",
  offline: "quiet",
  closed: "quiet",
  open: "quiet",
  bar: "accent",
  changed: "quiet",
  wrapped: "quiet",
};

/** A symbol in the colour of its meaning. */
export function icon(name: SymbolName, style?: Style): Span {
  const ink = INK[name];
  return { text: SYMBOLS[name], style: { ...(ink && { ink }), ...style, icon: true } };
}

export const nerdIcon = (symbol: string) => {
  const code = NERD[symbol];
  return code === undefined ? symbol : String.fromCodePoint(code);
};
