/** Every choice of colours on every ground: readable, and no state that could be taken for another one. */
import { expect, it } from "vite-plus/test";
import { paletteColor, to256 } from "../term/color.ts";
import type { Capabilities, Rgb } from "../term/types.ts";
import { difference, parseColor } from "../ui/oklab.ts";
import { styleNumber } from "../ui/screen/style.ts";
import { TEST_CAPABILITIES } from "../ui/testing.ts";
import { contrast, createTheme } from "../ui/theme.ts";
import type { Ink } from "../ui/types.ts";
import { PALETTES, sourceOf } from "./colours.ts";
import { createTestApp } from "./testing.ts";

const rgb = (hex: string) => parseColor(`#${hex}`)!;
const SOLARIZED = "073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5";
const GROUNDS: Readonly<Record<string, readonly [ground: string, text: string, palette?: string]>> =
  {
    dark: ["101114", "e4e6eb"],
    light: ["fcfcfd", "202127"],
    nordic: ["2e3440", "d8dee9", "3b4252 bd6062 a3d6a9 f0dfaf 8fb4d8 c7a9d9 b6d7a8 e5e9f0"],
    "solarized dark": ["002b36", "839496", SOLARIZED],
    "solarized light": ["fdf6e3", "657b83", SOLARIZED],
  };
const STATES = ["needs", "failed", "woke", "done", "working"] as const;

const on = (ground: string): Capabilities => {
  const [background, foreground, palette] = GROUNDS[ground]!;
  return {
    ...TEST_CAPABILITIES,
    background: rgb(background),
    foreground: rgb(foreground),
    palette: palette?.split(" ").map(rgb) ?? null,
  };
};
const colours = (ground: string, palette: string, colors: "true" | "256" = "true") => {
  const theme = createTheme(
    { ...on(ground), colors },
    false,
    "red-green",
    "normal",
    sourceOf(palette),
  );
  return (ink: Ink) => theme(styleNumber({ ink })).fg as Rgb;
};

it.each(Object.keys(GROUNDS).flatMap((ground) => PALETTES.map(({ id }) => [ground, id] as const)))(
  "on %s the states are readable and differ with colours %s, in 256 colours too",
  (ground, palette) => {
    const of = colours(ground, palette);
    const few = colours(ground, palette, "256");
    const shown = (ink: Ink) => paletteColor(to256(few(ink)), null);
    const background = on(ground).background!;
    for (const ink of [...STATES, "accent"] as const)
      expect(contrast(of(ink), background), ink).toBeGreaterThanOrEqual(4);
    const close = STATES.flatMap((one, index) =>
      STATES.slice(index + 1)
        .filter(
          (other) =>
            difference(of(one), of(other)) < 0.09 || difference(shown(one), shown(other)) < 0.09,
        )
        .map((other) => `${one} and ${other}`),
    );
    expect(close).toEqual([]);
    // Ours and the terminal's are as they were. The accent of a theme gives way to the states.
    if (typeof sourceOf(palette) === "string") return;
    for (const state of STATES)
      expect(difference(of("accent"), of(state)), `accent and ${state}`).toBeGreaterThanOrEqual(
        0.09,
      );
  },
);

it("takes the colours of a theme where it has them, and never its background", () => {
  const ocean = colours("dark", "ocean");
  const ours = colours("dark", "ours");
  expect(ocean("accent")).not.toEqual(ours("accent"));
  expect(ocean("failed")).not.toEqual(ours("failed"));
  expect(ocean("needs")).toEqual(ours("needs"));
  const theme = createTheme(on("dark"), false, "red-green", "normal", sourceOf("ocean"));
  expect(theme(styleNumber({ ink: "text" }))).toMatchObject({ fg: null, bg: null });
});

it("works where the terminal does not tell its background, and leaves its palette alone until chosen", () => {
  const silent = { ...on("dark"), background: null, foreground: null };
  const of = (palette: string, style: Parameters<typeof styleNumber>[0]) =>
    createTheme(silent, false, "red-green", "normal", sourceOf(palette))(styleNumber(style));
  expect(of("terminal", { ink: "done" }).fg).toBe(2);
  expect(of("ember", { ink: "accent" }).fg).toEqual(colours("dark", "ember")("accent"));
  expect(of("ember", { ink: "quiet" })).toMatchObject({ fg: null, dim: true });
  expect(of("ember", { ink: "done", paper: "marked" })).toMatchObject({ fg: null, reverse: true });
});

it("is tried on while one moves, put back by Esc and kept by Enter", async () => {
  const test = createTestApp({ size: [100, 30] });
  /** The bar at the marked row, as the terminal is told. */
  const accent = () => {
    const { x, y } = test.screen.find("▎")!;
    return test.screen.cell(x, y).sequence;
  };
  const before = accent();
  await test.play("<ctrl+k>colours<enter>", "<enter>");
  expect(accent()).toEqual(before);
  await test.play("<down><down><down>");
  expect(accent()).not.toEqual(before);
  expect(test.settings().palette).toBe("terminal");
  await test.play("<escape>");
  expect(accent()).toEqual(before);
  await test.play("<enter>", "ocean<enter>");
  expect(test.settings().palette).toBe("ocean");
  expect(accent()).not.toEqual(before);
  await test.play("<ctrl+z>");
  expect(accent()).toEqual(before);
});
