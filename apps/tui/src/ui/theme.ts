/**
 * From meaning to colour. Neutrals are mixed from the terminal's own text and background. A state colour comes from the
 * terminal's palette if it still means the same there and is as easy to see, otherwise it is ours.
 */
import type { Capabilities, CellStyle, Rgb } from "../term/types.ts";
import { paletteColor, to256, toCube } from "../term/color.ts";
import { difference, fromLch } from "./oklab.ts";
import { exactOf, meaningOf, type Meaning, styleNumber } from "./screen/style.ts";
import type { ChangeColors, ColorSource, Ink, Paper, QuietText } from "./types.ts";

/** What a style becomes for the terminal at hand. */
export type Theme = (style: number) => CellStyle;

const READABLE = 4.6;
const READABLE_ON_PAPER = 4.5;
/** Quiet text starts at `share` of the way to plain text and goes up to `most` until it has the contrast. */
const QUIETNESS = {
  normal: { share: 0.42, most: 1, readable: READABLE },
  // Not all the way: on a pale terminal it would no longer differ from plain text.
  stronger: { share: 0.62, most: 0.82, readable: 7 },
} as const satisfies Record<QuietText, unknown>;
/** What a colour of the terminal needs to stand for a state. Pastels pass, the greyish defaults of Alacritty do not. */
const THEIRS_READABLE = 4.5;
const THEIRS_VIVID = 0.36;

const mix = (from: Rgb, to: Rgb, share: number): Rgb => [
  Math.round(from[0] + (to[0] - from[0]) * share),
  Math.round(from[1] + (to[1] - from[1]) * share),
  Math.round(from[2] + (to[2] - from[2]) * share),
];

function luminance(color: Rgb): number {
  const [red, green, blue] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrast(one: Rgb, other: Rgb): number {
  const a = luminance(one);
  const b = luminance(other);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** 0 for grey, 1 for the purest form of a colour at its lightness. */
function saturation(color: Rgb): number {
  const most = Math.max(...color);
  const least = Math.min(...color);
  return most === least ? 0 : (most - least) / (255 - Math.abs(most + least - 255));
}

/** 0 to 360, or null for a colour that is nearly grey. */
function hueOf([red, green, blue]: Rgb): number | null {
  const most = Math.max(red, green, blue);
  const span = most - Math.min(red, green, blue);
  if (span < 24) return null;
  const sixth =
    most === red
      ? ((green - blue) / span) % 6
      : most === green
        ? (blue - red) / span + 2
        : (red - green) / span + 4;
  return (sixth * 60 + 360) % 360;
}

/** Two states closer than this could be taken for one another. */
const APART = 0.09;

type Hue = "accent" | "working" | "done" | "needs" | "woke" | "failed" | "blue" | "orange";

/** The range in which people still call a colour by its name, and T3's own shade of it. */
const HUES: Record<Hue, { slot: number; from: number; to: number; onDark: Rgb; onLight: Rgb }> = {
  accent: { slot: 4, from: 200, to: 245, onDark: [111, 155, 255], onLight: [47, 95, 224] },
  working: { slot: 6, from: 170, to: 205, onDark: [92, 196, 221], onLight: [11, 116, 144] },
  done: { slot: 2, from: 85, to: 165, onDark: [95, 207, 150], onLight: [10, 122, 80] },
  needs: { slot: 5, from: 255, to: 325, onDark: [199, 146, 245], onLight: [138, 59, 214] },
  woke: { slot: 3, from: 38, to: 65, onDark: [236, 201, 92], onLight: [152, 102, 0] },
  failed: { slot: 1, from: 340, to: 380, onDark: [242, 119, 122], onLight: [204, 47, 53] },
  // The desktop app's own for changes. Always ours: a palette has no orange.
  blue: { slot: 4, from: 0, to: -1, onDark: [81, 162, 255], onLight: [21, 93, 252] },
  orange: { slot: 3, from: 0, to: -1, onDark: [255, 137, 4], onLight: [245, 73, 0] },
};
/** What tells how a thread stands. These have to differ from each other whatever colours they come from. */
const STATES: ReadonlyArray<Hue> = ["needs", "failed", "woke", "done", "working"];
const CHANGES = {
  "red-green": { added: "done", removed: "failed" },
  "blue-orange": { added: "blue", removed: "orange" },
} as const satisfies Record<ChangeColors, Record<"added" | "removed", Hue>>;

/** Inks that share a colour with a state. Everything not named here is plain text. */
const HUE_OF: Partial<Record<Ink, Hue>> = {
  accent: "accent",
  needs: "needs",
  failed: "failed",
  woke: "woke",
  done: "done",
  working: "working",
  running: "failed",
};
const hueOfInk = (ink: Ink, changes: ChangeColors) =>
  ink === "added" || ink === "removed" ? CHANGES[changes][ink] : HUE_OF[ink];
const QUIET: ReadonlySet<Ink> = new Set(["quiet", "keyword", "comment"]);
/** The two hues of code (docs/design.md, "Code"), in OKLCH. `above` lifts one over the other. */
const CODE = {
  cool: { hue: 262, above: 1 },
  warm: { hue: 60, above: 1.15 },
} as const;
const CODE_CHROMA = 0.075;
const CODE_OF: Partial<Record<Ink, keyof typeof CODE>> = {
  keyword: "cool",
  string: "warm",
  number: "warm",
};

const cell = (meaning: Meaning, colors: Partial<CellStyle>): CellStyle => ({
  fg: null,
  bg: null,
  bold: meaning.bold,
  dim: false,
  italic: meaning.italic,
  reverse: false,
  strike: meaning.strike,
  underline: meaning.underline ? "single" : "none",
  link: meaning.link,
  ...colors,
});

function mixedTheme(
  text: Rgb,
  ground: Rgb,
  capabilities: Capabilities,
  changes: ChangeColors,
  quietness: QuietText,
  source: ColorSource,
): Theme {
  const readable = (from: Rgb): Rgb => {
    let color = from;
    for (let share = 0.04; contrast(color, ground) < READABLE && share <= 1; share += 0.04)
      color = mix(from, text, share);
    return color;
  };
  const light = luminance(ground) > 0.4;
  const theme = typeof source === "string" ? null : source[light ? "light" : "dark"];
  const means = (color: Rgb, { from, to }: (typeof HUES)[Hue]) => {
    const angle = hueOf(color);
    const inside = (at: number) => at >= from && at <= to;
    return angle !== null && (inside(angle) || inside(angle + 360));
  };
  /** Those that somebody else chose, the best one first. */
  const offered = (name: Hue): ReadonlyArray<Rgb> => {
    if (theme) return name === "failed" || name === "woke" ? theme[name].map(readable) : [];
    const own = source === "terminal" ? capabilities.palette?.[HUES[name].slot] : undefined;
    return own && contrast(own, ground) >= THEIRS_READABLE ? [own] : [];
  };
  const ours = (name: Hue) => readable(light ? HUES[name].onLight : HUES[name].onDark);
  /** In 256 colours two shades can become the same one, so what counts is what the terminal shows. */
  const seen = (color: Rgb) =>
    capabilities.colors === "256" ? paletteColor(to256(color), null) : color;
  const isApart = (color: Rgb, others: ReadonlyArray<Rgb>) =>
    others.every((other) => difference(seen(color), seen(other)) >= APART);
  const colors = {} as Record<Hue, Rgb>;
  for (const name of Object.keys(HUES) as ReadonlyArray<Hue>) {
    const others = STATES.includes(name)
      ? STATES.filter((state) => state !== name).map((state) => colors[state] ?? ours(state))
      : [];
    colors[name] =
      offered(name).find(
        (color) =>
          means(color, HUES[name]) && saturation(color) >= THEIRS_VIVID && isApart(color, others),
      ) ?? ours(name);
  }
  if (theme) {
    // An accent is often the green or purple of a state here. It gets paler until nobody takes it for one. After half of the way it would be nearly grey, so then it is ours.
    const accent = readable(theme.accent);
    const states = STATES.map((state) => colors[state]);
    for (let share = 0; share < 0.5; share += 0.05) {
      const paler = mix(accent, text, share);
      if (!isApart(paler, states)) continue;
      colors.accent = paler;
      break;
    }
  }
  const wanted = QUIETNESS[quietness];
  let { share }: { share: number } = wanted;
  while (share < wanted.most && contrast(mix(ground, text, share), ground) < wanted.readable)
    share = Math.min(share + 0.02, wanted.most);
  const quiet = readable(mix(ground, text, share));
  const rule = mix(ground, text, 0.24);
  const papers: Record<Paper, Rgb> = {
    marked: mix(ground, text, 0.12),
    selected: mix(ground, text, 0.28),
    added: mix(ground, colors[CHANGES[changes].added], 0.16),
    removed: mix(ground, colors[CHANGES[changes].removed], 0.16),
  };
  /** Code stands on these, whichever two colours stand for changes. */
  const grounds = [
    ground,
    papers.marked,
    ...(["done", "failed", "blue", "orange"] as const).map((name) =>
      mix(ground, colors[name], 0.16),
    ),
  ];
  /** A paper takes some of the contrast away. Plain text has less than that on it in a few themes, and is the most there is. */
  const onPaper = (paper: Rgb) => Math.min(READABLE_ON_PAPER, contrast(text, paper) * 0.97);
  /** The first lightness, from the ground on, that has the contrast everywhere code stands. */
  const code = ({ hue: angle, above }: (typeof CODE)[keyof typeof CODE]): Rgb => {
    const most = contrast(text, ground);
    // The middle between quiet and plain text, as a ratio. Dark on light looks stronger than light on dark.
    const middle = Math.max(READABLE, Math.sqrt(READABLE * most)) * above * (light ? 0.8 : 1);
    const wanted = [
      [ground, Math.min(middle, most)],
      ...grounds.map((paper) => [paper, onPaper(paper)] as const),
    ] as const;
    for (let step = 0; step <= 200; step += 1) {
      const color = fromLch((light ? 200 - step : step) / 200, CODE_CHROMA, angle);
      if (luminance(color) > luminance(ground) === light) continue;
      if (wanted.every(([paper, least]) => contrast(color, paper) >= least))
        return capabilities.colors === "256" ? toCube(color) : color;
    }
    return text;
  };
  const codes = { cool: code(CODE.cool), warm: code(CODE.warm) };
  const quietOn = (paper: Rgb): Rgb => {
    let color = quiet;
    for (let more = 0.04; contrast(color, paper) < READABLE_ON_PAPER && more < 1; more += 0.04)
      color = mix(quiet, text, more);
    return color;
  };
  const quiets = { added: quietOn(papers.added), removed: quietOn(papers.removed) };
  const inkOf = (ink: Ink, paper: Paper | null = null): Rgb | null => {
    const name = hueOfInk(ink, changes);
    if (name !== undefined) return colors[name];
    const ofCode = CODE_OF[ink];
    if (ofCode !== undefined) return codes[ofCode];
    if (QUIET.has(ink)) return paper === "added" || paper === "removed" ? quiets[paper] : quiet;
    return ink === "rule" ? rule : null;
  };
  return (style) => {
    const meaning = meaningOf(style);
    const { ink, paper } = meaning;
    // These would disappear in the strongest paper.
    const isLost = paper === "selected" && (QUIET.has(ink) || CODE_OF[ink] !== undefined);
    return cell(meaning, {
      fg: isLost ? null : inkOf(ink, paper),
      ...(ink === "comment" && { italic: true }),
      bg: meaning.paper === null ? null : papers[meaning.paper],
    });
  };
}

/** The palette as it is: faint for secondary text, reversed for the marked row, coloured text for changed lines. */
function plainTheme(colored: boolean, changes: ChangeColors, quietness: QuietText): Theme {
  return (style) => {
    const meaning = meaningOf(style);
    if (meaning.paper === "marked" || meaning.paper === "selected")
      return cell(meaning, { reverse: true });
    const name = hueOfInk(meaning.paper ?? meaning.ink, changes);
    const slot = name && HUES[name].slot;
    if (colored && slot !== undefined) return cell(meaning, { fg: slot });
    const dim = quietness === "normal" && QUIET.has(meaning.ink);
    return cell(meaning, { dim: dim || meaning.ink === "rule" });
  };
}

/** What is assumed of a terminal that does not say, and painted where the person wants the other one. */
export const GROUNDS = {
  dark: { foreground: [228, 230, 235], background: [16, 17, 20] },
  light: { foreground: [32, 33, 39], background: [252, 252, 253] },
} as const satisfies Record<string, { foreground: Rgb; background: Rgb }>;

/** The colours somebody chose, in a terminal that does not tell its background: only the inks, all else is its palette. */
function guessedTheme(
  plain: Theme,
  capabilities: Capabilities,
  changes: ChangeColors,
  source: ColorSource,
): Theme {
  const { foreground, background } = GROUNDS[capabilities.dark ? "dark" : "light"];
  const mixed = mixedTheme(foreground, background, capabilities, changes, "normal", source);
  return (style) => {
    const found = plain(style);
    const isInk = typeof found.fg === "number" && meaningOf(style).paper === null;
    return isInk ? { ...found, fg: mixed(style).fg } : found;
  };
}

/** Black and white of the palette, for a ground we paint ourselves. */
const PLAIN_GROUND = { dark: { fg: 15, bg: 0 }, light: { fg: 0, bg: 15 } } as const;

/** `painted`: everything without a background gets that of the capabilities, see adapt.ts. */
export function createTheme(
  capabilities: Capabilities,
  painted = false,
  changes: ChangeColors = "red-green",
  quietness: QuietText = "normal",
  source: ColorSource = "terminal",
): Theme {
  const { background, colors, dark, foreground } = capabilities;
  const isRich = colors === "true" || colors === "256";
  const mixed = isRich && foreground !== null && background !== null;
  const plain = plainTheme(colors !== "none", changes, quietness);
  const byMeaning = mixed
    ? mixedTheme(foreground, background, capabilities, changes, quietness, source)
    : isRich && source !== "terminal"
      ? guessedTheme(plain, capabilities, changes, source)
      : plain;
  const theme: Theme = (style) => {
    const own = exactOf(style);
    if (own === undefined) return byMeaning(style);
    if (own.paper === null || own.bg !== null) return own;
    const { bg, reverse } = byMeaning(styleNumber({ paper: own.paper }));
    return { ...own, bg, reverse: own.reverse !== reverse };
  };
  if (!painted) return theme;
  const ground = mixed ? { fg: foreground, bg: background } : PLAIN_GROUND[dark ? "dark" : "light"];
  return (style) => {
    const found = theme(style);
    return { ...found, fg: found.fg ?? ground.fg, bg: found.bg ?? ground.bg };
  };
}
