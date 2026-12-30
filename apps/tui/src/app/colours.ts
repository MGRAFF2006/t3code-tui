/**
 * Where the accent and the state colours come from. A theme of T3 gives an accent, an error and a warning; its background,
 * fonts and CSS are left out, because those belong to the terminal.
 */
import { BUILT_IN_THEMES, getThemeColorsForAppearance } from "@t3tools/shared/themePalettes";
import { parseColor } from "../ui/oklab.ts";
import type { ColorSource, ThemeColors } from "../ui/types.ts";

const isColor = <T>(color: T | null): color is T => color !== null;

function colorsOf(theme: (typeof BUILT_IN_THEMES)[number], look: "dark" | "light"): ThemeColors {
  const has = getThemeColorsForAppearance(theme, look) ?? theme.colors;
  // Those for text come first. The others are made to stand behind it.
  const of = (...found: ReadonlyArray<string>) => found.map(parseColor).filter(isColor);
  return {
    accent: parseColor(has.accent)!,
    failed: of(has.errorForeground, has.error),
    woke: of(has.warningForeground, has.warning),
  };
}

const THEMES = new Map<string, { readonly name: string; readonly source: ColorSource }>([
  ["terminal", { name: "from the terminal", source: "terminal" }],
  ["ours", { name: "ours", source: "ours" }],
  ...BUILT_IN_THEMES.map(
    (theme) =>
      [
        theme.id,
        {
          name: theme.label,
          source: { dark: colorsOf(theme, "dark"), light: colorsOf(theme, "light") },
        },
      ] as const,
  ),
]);

export const PALETTES = [...THEMES].map(([id, { name }]) => ({ id, name }));
export const isPalette = (id: unknown): id is string => typeof id === "string" && THEMES.has(id);
export const sourceOf = (id: string): ColorSource => THEMES.get(id)?.source ?? "terminal";
