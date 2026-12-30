/** What the terminal can do, after the person's wishes: another ground, fewer colours, plain characters. */
import { isDark } from "../term/capabilities.ts";
import type { Capabilities } from "../term/types.ts";
import { GROUNDS } from "./theme.ts";
import type { ChangeColors, ColorSource, QuietText } from "./types.ts";
import { variable } from "../name.ts";

export interface ThemeOptions {
  /** Light or dark, whatever the terminal is. Against its own background we paint one, or nothing could be read. */
  readonly assume?: "dark" | "light";
  /** `red-green` if left out. */
  readonly changes?: ChangeColors;
  /** `terminal` if left out. */
  readonly source?: ColorSource;
  /** `normal` if left out. */
  readonly quiet?: QuietText;
}

/** For testers: every form in any terminal. */
export interface Forced {
  readonly colors?: Capabilities["colors"];
  readonly ascii?: boolean;
}

export interface Adapted {
  readonly capabilities: Capabilities;
  /** Every cell gets the background of `capabilities`. */
  readonly painted: boolean;
}

const DEPTHS = ["true", "256", "16", "none"] as const;

/** `NONAME_COLORS=true|256|16|none` and `NONAME_ASCII=1`, with the name of the program. */
export function forcedFrom(env: Readonly<Record<string, string | undefined>>): Forced {
  const colors = DEPTHS.find((depth) => depth === variable("COLORS", env));
  const ascii = variable("ASCII", env) === "1";
  return { ...(colors && { colors }), ...(ascii && { ascii }) };
}

export function adapt(terminal: Capabilities, theme: ThemeOptions, forced: Forced): Adapted {
  if (theme.assume === undefined && forced.colors === undefined && !forced.ascii)
    return { capabilities: terminal, painted: false };
  const wished = {
    ...terminal,
    colors: forced.colors ?? terminal.colors,
    unicode: terminal.unicode && !forced.ascii,
  };
  if (theme.assume === undefined) return { capabilities: wished, painted: false };
  const ground = GROUNDS[theme.assume];
  const dark = theme.assume === "dark";
  const isAlready = (terminal.background ? isDark(terminal.background) : terminal.dark) === dark;
  return isAlready
    ? {
        capabilities: {
          ...wished,
          foreground: terminal.foreground ?? ground.foreground,
          background: terminal.background ?? ground.background,
        },
        painted: false,
      }
    : { capabilities: { ...wished, ...ground, dark }, painted: wished.colors !== "none" };
}
