import type { Reply } from "./replies.ts";
import type { Capabilities, Rgb } from "./types.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** Facts from the running tmux server, which knows more than its answers on the terminal say. */
export interface TmuxFacts {
  readonly version: string;
  /** Escape sequences may be passed through to the terminal outside. */
  readonly passthrough: boolean;
  readonly clipboard: boolean;
  /** Shift+Enter reaches us: tmux was told to pass such keys on, and the terminal outside is one it knows. */
  readonly extendedKeys: boolean;
  readonly focusEvents: boolean;
  readonly features: ReadonlyArray<string>;
  /** Name and version of the terminal outside, as it told tmux. */
  readonly outside: string;
}

/** Everything the terminal said so far, unjudged. */
export interface Answers {
  /** All questions of the first round were answered or passed over. */
  settled: boolean;
  attributes: ReadonlyArray<number> | null;
  secondary: ReadonlyArray<number> | null;
  version: string | null;
  readonly modes: Map<number, number>;
  readonly termcap: Map<string, string | null>;
  keyboard: number | null;
  modifyKeys: number | null;
  /** The style reported back after setting an exact colour and a curly underline. */
  style: string | null;
  foreground: Rgb | null;
  background: Rgb | null;
  readonly palette: Map<number, Rgb>;
  cell: { readonly width: number; readonly height: number } | null;
  /** Measured widths of test text by screen row, see `WIDTH_PROBES`. */
  readonly widths: Map<number, number>;
  /** Its own shape, before we changed it. */
  cursorShape: number | null;
  graphics: boolean;
  /** Number of the notification command that answered or is known to work. */
  notifications: boolean;
  pointerShapes: boolean;
  tmux: TmuxFacts | null;
}

export const emptyAnswers = (): Answers => ({
  settled: false,
  attributes: null,
  secondary: null,
  version: null,
  modes: new Map(),
  termcap: new Map(),
  keyboard: null,
  modifyKeys: null,
  style: null,
  foreground: null,
  background: null,
  palette: new Map(),
  cell: null,
  widths: new Map(),
  cursorShape: null,
  graphics: false,
  notifications: false,
  pointerShapes: false,
  tmux: null,
});

/** Test text drawn below the first row before the first frame covers it. The cursor position tells the width. */
export const WIDTH_PROBES: ReadonlyArray<{ readonly row: number; readonly text: string }> = [
  { row: 2, text: "ä" },
  { row: 3, text: "\u{1f468}‍\u{1f469}‍\u{1f467}" },
  { row: 4, text: "❤️" },
];

export const GRAPHICS_QUERY_ID = 4_211;

export function record(answers: Answers, reply: Reply, columns: number, rows: number): void {
  switch (reply.kind) {
    case "attributes":
      answers.attributes = reply.values;
      return;
    case "secondary":
      answers.secondary = reply.values;
      return;
    case "version":
      answers.version = reply.text;
      return;
    case "mode":
      if (!answers.modes.has(reply.mode)) answers.modes.set(reply.mode, reply.state);
      return;
    case "keyboard":
      answers.keyboard = reply.flags;
      return;
    case "modify-keys":
      answers.modifyKeys = reply.level;
      return;
    case "termcap":
      answers.termcap.set(reply.name, reply.value);
      return;
    case "style":
      answers.style = reply.sgr;
      return;
    case "color":
      if (reply.slot === "foreground") answers.foreground = reply.rgb;
      else if (reply.slot === "background") answers.background = reply.rgb;
      else answers.palette.set(reply.slot, reply.rgb);
      return;
    case "cursor":
      answers.widths.set(reply.row, reply.column - 1);
      return;
    case "pixels":
      if (reply.width <= 0 || reply.height <= 0) return;
      if (reply.of === "cell") answers.cell = { width: reply.width, height: reply.height };
      else
        answers.cell ??= {
          width: Math.floor(reply.width / columns),
          height: Math.floor(reply.height / rows),
        };
      return;
    case "resize":
      if (reply.width > 0 && reply.height > 0)
        answers.cell = {
          width: Math.floor(reply.width / reply.columns),
          height: Math.floor(reply.height / reply.rows),
        };
      return;
    case "graphics":
      if (reply.id === GRAPHICS_QUERY_ID) answers.graphics = reply.ok;
      return;
    case "command":
      if (reply.number === 99 && reply.body.includes("p=?")) answers.notifications = true;
      if (reply.number === 22) answers.pointerShapes = reply.body.startsWith("1");
      return;
    case "cursor-shape":
      answers.cursorShape ??= reply.number;
      return;
    case "status":
    case "scheme":
    case "unknown":
      return;
  }
}

export function multiplexer(env: Env, version: string | null): "tmux" | "screen" | null {
  const term = env.TERM ?? "";
  if (version?.startsWith("tmux") || env.TMUX || term.startsWith("tmux")) return "tmux";
  // tmux used this name as well before it had its own.
  return env.STY || term.startsWith("screen") ? "screen" : null;
}

/** Terminals that print or misread what they do not know. They get only the oldest questions. */
export function simpleTerminal(env: Env): boolean {
  return /^(?:dumb|linux|vt\d|cons)/.test(env.TERM ?? "") || !env.TERM;
}

export function isDark([red, green, blue]: Rgb): boolean {
  return 0.299 * red + 0.587 * green + 0.114 * blue < 128;
}

/**
 * Alacritty answers no question about colours or underlines, and its own configuration may hide its name. But whoever
 * knows synchronized frames or the Kitty keyboard is young enough to have both.
 */
const modern = (answers: Answers) =>
  answers.keyboard !== null || (answers.modes.get(2026) ?? 0) > 0;

function colors(env: Env, answers: Answers): Capabilities["colors"] {
  const term = env.TERM ?? "";
  if (env.NO_COLOR || term === "dumb" || /^vt\d/.test(term)) return "none";
  const said =
    /(?:^|[:;])48[:;]2[:;]/.test(answers.style ?? "") ||
    ["RGB", "Tc"].some((name) => typeof answers.termcap.get(name) === "string");
  if (said || /^(?:truecolor|24bit)$/i.test(env.COLORTERM ?? "")) return "true";
  // tmux takes exact colours and reduces them itself to what is outside.
  if (
    multiplexer(env, answers.version) === "tmux" ||
    modern(answers) ||
    /-direct$|^alacritty/.test(term)
  )
    return "true";
  return /256/.test(term) || /^(?:xterm-(?:kitty|ghostty)|foot|wezterm)/.test(term) ? "256" : "16";
}

const versionAtLeast = (text: string, name: string, wanted: ReadonlyArray<number>) => {
  const found = new RegExp(`^${name}[ (/]*(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?`, "i").exec(text);
  if (found === null) return false;
  for (const [index, part] of wanted.entries()) {
    const have = Number(found[index + 1] ?? 0);
    if (have !== part) return have > part;
  }
  return true;
};

/** OSC 9;4. Terminals that do not know it show it as a notification, so only those that surely do. */
const showsProgress = (version: string) =>
  versionAtLeast(version, "ghostty", [1, 2]) ||
  versionAtLeast(version, "kitty", [0, 42]) ||
  versionAtLeast(version, "iTerm2", [3, 6, 6]) ||
  versionAtLeast(version, "WezTerm", [20_250_000]);

/**
 * Alacritty before 0.16 speaks the Kitty protocol but still sends Shift+Enter as Enter. It only gives the version of its
 * inner part, 0.25.1 as 2501.
 */
const losesShiftEnter = ({ version, secondary }: Answers) =>
  version === null && secondary?.[0] === 0 && secondary[2] === 1 && secondary[1]! < 2_501;

function fullKeyboard(answers: Answers): boolean {
  if (answers.tmux !== null) return answers.tmux.extendedKeys;
  // WezTerm follows our wish for such keys but does not say so.
  if ((answers.modifyKeys ?? 0) > 0 || answers.version?.startsWith("WezTerm")) return true;
  return ((answers.keyboard ?? 0) & 1) !== 0 && !losesShiftEnter(answers);
}

export type NotificationForm = 9 | 99 | 777 | null;

export function notificationForm(answers: Answers): NotificationForm {
  const version = answers.tmux?.outside || answers.version || "";
  if (answers.tmux !== null && !answers.tmux.passthrough) return null;
  if (answers.notifications || /^(?:kitty|foot)/i.test(version)) return 99;
  if (/^(?:ghostty|WezTerm)/i.test(version)) return 777;
  return /^iTerm2/i.test(version) ? 9 : null;
}

function images(env: Env, answers: Answers): Capabilities["images"] {
  // Through tmux the terminal outside answers, but the image lands wherever tmux last left its cursor and stays there.
  if (answers.graphics && answers.tmux === null) return "kitty";
  if (/^(?:iTerm2|WezTerm)/i.test(answers.version ?? "")) return "iterm2";
  // tmux says yes for itself, whatever is outside.
  if (answers.tmux !== null) return answers.tmux.features.includes("sixel") ? "sixel" : null;
  return answers.attributes?.slice(1).includes(4) && multiplexer(env, answers.version) === null
    ? "sixel"
    : null;
}

function clipboard(answers: Answers): Capabilities["clipboardWrite"] {
  if (answers.tmux !== null) return answers.tmux.clipboard ? "yes" : "unknown";
  if (typeof answers.termcap.get("Ms") === "string" || answers.attributes?.slice(1).includes(52))
    return "yes";
  return "unknown";
}

function speaksUtf8(env: Env, answers: Answers): boolean {
  const measured = answers.widths.get(2);
  if (measured !== undefined) return measured === 1;
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
  return /utf-?8/i.test(locale) || locale === "";
}

/**
 * tmux counts whole characters itself and tells us its own opinion. If the terminal outside draws them otherwise, the
 * rest of the row is damaged, so without knowing that both agree nobody should send such text.
 */
function trustedWidths(env: Env, answers: Answers): boolean {
  if (multiplexer(env, answers.version) === null) return true;
  const outside = answers.tmux?.outside ?? "";
  return /^(?:ghostty|foot)/i.test(outside) || versionAtLeast(outside, "kitty", [0, 42]);
}

/** Careful without answers, better with each one. */
export function capabilities(env: Env, answers: Answers): Capabilities {
  const simple = simpleTerminal(env);
  const inside = multiplexer(env, answers.version);
  const known = (mode: number) => [1, 2, 3].includes(answers.modes.get(mode) ?? 0);
  const palette = Array.from({ length: 16 }, (_, index) => answers.palette.get(index));
  const scheme = Number((env.COLORFGBG ?? "").split(";").at(-1) || Number.NaN);
  const version = answers.tmux?.outside || answers.version || "";
  return {
    colors: colors(env, answers),
    unicode: speaksUtf8(env, answers),
    dark:
      answers.background === null
        ? !(scheme === 7 || (scheme > 8 && scheme < 16))
        : isDark(answers.background),
    foreground: answers.foreground,
    background: answers.background,
    palette: palette.every((color) => color !== undefined) ? palette : null,
    fullKeyboard: fullKeyboard(answers),
    synchronizedOutput: known(2026),
    styledUnderline:
      !simple &&
      (inside === "tmux" ||
        /(?:^|;)4:3(?:;|$)/.test(answers.style ?? "") ||
        ["Smulx", "Su"].some((name) => typeof answers.termcap.get(name) === "string") ||
        (answers.style === null && modern(answers))),
    links:
      !simple &&
      inside !== "screen" &&
      !answers.version?.startsWith("XTerm") &&
      (answers.tmux === null || answers.tmux.features.includes("hyperlinks")),
    clipboardWrite: simple ? "no" : clipboard(answers),
    notifications: notificationForm(answers) === null ? null : "terminal",
    focusEvents: !simple && (answers.tmux === null || answers.tmux.focusEvents),
    progress: showsProgress(version) && (answers.tmux === null || answers.tmux.passthrough),
    images: images(env, answers),
    cellPixels: answers.cell,
    graphemeWidths: trustedWidths(env, answers) && answers.widths.get(3) === 2,
    variationWidths: trustedWidths(env, answers) && answers.widths.get(4) === 2,
    pointerShapes: answers.pointerShapes,
    multiplexer: inside,
  };
}
