import { describe, expect, it } from "vite-plus/test";

import type { Capabilities, Rgb } from "../term/types.ts";
import { styleNumber } from "./screen/style.ts";
import { TEST_CAPABILITIES } from "./testing.ts";
import { paletteColor, to256 } from "../term/color.ts";
import { difference } from "./oklab.ts";
import { contrast, createTheme } from "./theme.ts";
import type { Ink, Paper } from "./types.ts";

const rgb = (hex: string): Rgb =>
  [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
const terminal = (background: string, foreground: string, palette?: string): Capabilities => ({
  ...TEST_CAPABILITIES,
  background: rgb(background),
  foreground: rgb(foreground),
  palette: palette?.split(" ").map(rgb) ?? null,
});
// Black, red, green, yellow, blue, magenta, cyan, white.
const ALACRITTY = terminal(
  "101114",
  "e4e6eb",
  "181818 ac4242 90a959 f4bf75 6a9fb5 aa759f 75b5aa d8d8d8",
);
const NORDIC = terminal(
  "2e3440",
  "d8dee9",
  "3b4252 bd6062 a3d6a9 f0dfaf 8fb4d8 c7a9d9 b6d7a8 e5e9f0",
);
const LIGHT = terminal("fcfcfd", "202127");
const color = (capabilities: Capabilities, ink: Ink, paper?: Paper) =>
  createTheme(capabilities)(styleNumber({ ink, ...(paper && { paper }) }));

describe("theme", () => {
  it("uses our own colours where those of the terminal are dull", () => {
    const own = terminal("101114", "e4e6eb");
    for (const ink of ["needs", "failed", "done", "working", "accent", "woke"] as const)
      expect(color(ALACRITTY, ink)).toEqual(color(own, ink));
  });

  it("uses those of the terminal where they are clear and mean the same", () => {
    expect(color(NORDIC, "needs").fg).toEqual(rgb("c7a9d9"));
    expect(color(NORDIC, "done").fg).toEqual(rgb("a3d6a9"));
    // Its cyan is a green, which would look like "Done".
    expect(color(NORDIC, "working").fg).not.toEqual(rgb("b6d7a8"));
  });

  it.each([ALACRITTY, NORDIC, LIGHT])("keeps everything readable", (capabilities) => {
    for (const ink of ["quiet", "accent", "needs", "failed", "woke", "done", "working"] as const)
      expect(
        contrast(color(capabilities, ink).fg as Rgb, capabilities.background!),
      ).toBeGreaterThanOrEqual(4.5);
  });

  it("shows changes in blue and orange for those who cannot tell red from green", () => {
    const of = (capabilities: Capabilities, ink: Ink, paper?: Paper) =>
      createTheme(
        capabilities,
        false,
        "blue-orange",
      )(styleNumber({ ink, ...(paper && { paper }) }));
    expect(of(NORDIC, "added").fg).toEqual([81, 162, 255]);
    expect(of(NORDIC, "removed").fg).toEqual([255, 137, 4]);
    expect(of(NORDIC, "done")).toEqual(color(NORDIC, "done"));
    const plain = { ...NORDIC, colors: "16" } as const;
    expect([of(plain, "text", "added").fg, of(plain, "text", "removed").fg]).toEqual([4, 3]);
  });

  it("brings quiet text closer to plain text on request, and nothing else", () => {
    const stronger = (capabilities: Capabilities, ink: Ink) =>
      createTheme(capabilities, false, "red-green", "stronger")(styleNumber({ ink }));
    for (const capabilities of [ALACRITTY, NORDIC, LIGHT]) {
      const ground = capabilities.background!;
      const quiet = contrast(stronger(capabilities, "quiet").fg as Rgb, ground);
      expect(quiet).toBeGreaterThan(contrast(color(capabilities, "quiet").fg as Rgb, ground));
      expect(quiet).toBeGreaterThanOrEqual(6.2);
      expect(quiet).toBeLessThan(contrast(capabilities.foreground!, ground) * 0.8);
      for (const ink of ["needs", "failed", "done", "rule", "text"] as const)
        expect(stronger(capabilities, ink)).toEqual(color(capabilities, ink));
    }
    const plain = { ...ALACRITTY, colors: "16" } as const;
    expect(stronger(plain, "quiet")).toEqual(color(plain, "text"));
    expect(stronger(plain, "rule").dim).toBe(true);
  });

  describe("code", () => {
    const SOLARIZED_DARK = terminal("002b36", "839496");
    const SOLARIZED_LIGHT = terminal("fdf6e3", "657b83");
    /** How somebody sees it who lacks the green or the red cones (Viénot 1999). */
    const seenWithout = ([r, g, b]: Rgb, cone: "green" | "red"): Rgb => {
      const linear = [r, g, b].map((part) => (part / 255) ** 2.2) as [number, number, number];
      const [one, two, three, four] =
        cone === "green"
          ? [0.29275, 0.70725, -0.02234, 0.02234]
          : [0.11238, 0.88762, 0.00401, -0.00401];
      const yellow = one! * linear[0] + two! * linear[1];
      const blue = three! * linear[0] + four! * linear[1] + linear[2];
      return [yellow, yellow, blue].map((part) =>
        Math.round(255 * Math.max(0, Math.min(1, part)) ** (1 / 2.2)),
      ) as unknown as Rgb;
    };

    it.each([
      ["dark", ALACRITTY],
      ["light", LIGHT],
      ["nordic", NORDIC],
      ["solarized dark", SOLARIZED_DARK],
      ["solarized light", SOLARIZED_LIGHT],
    ] as const)("can be read on %s and on changed lines, and its two hues differ", (_name, at) => {
      for (const pair of ["red-green", "blue-orange"] as const) {
        const theme = createTheme(at, false, pair);
        const cell = (ink: Ink, paper?: Paper) =>
          theme(styleNumber({ ink, ...(paper && { paper }) }));
        for (const paper of [undefined, "added", "removed", "marked"] as const) {
          const ground = (cell("text", paper).bg ?? at.background) as Rgb;
          const most = contrast(at.foreground!, ground);
          for (const ink of ["keyword", "string", "number"] as const)
            expect(
              contrast(cell(ink, paper).fg as Rgb, ground),
              `${ink} on ${paper}`,
            ).toBeGreaterThanOrEqual(Math.min(4.5, most * 0.97) - 0.01);
          if (paper === "added" || paper === "removed")
            expect(contrast(cell("comment", paper).fg as Rgb, ground)).toBeGreaterThanOrEqual(
              Math.min(4.5, most) - 0.15,
            );
        }
      }
      const [cool, warm] = [color(at, "keyword").fg as Rgb, color(at, "string").fg as Rgb];
      expect(difference(cool, warm)).toBeGreaterThan(0.12);
      for (const cone of ["green", "red"] as const)
        expect(difference(seenWithout(cool, cone), seenWithout(warm, cone))).toBeGreaterThan(0.12);
      // Neither becomes a grey of the 256.
      const few = { ...at, colors: "256" } as const;
      for (const ink of ["keyword", "string"] as const)
        expect(to256(color(few, ink).fg as Rgb)).toBeLessThan(232);
      const shown = (ink: Ink) => paletteColor(to256(color(few, ink).fg as Rgb), null);
      expect(difference(shown("keyword"), shown("string"))).toBeGreaterThan(0.1);
    });

    it("has the shades of docs/design.md", () => {
      const both = (at: Capabilities) => [color(at, "keyword").fg, color(at, "number").fg];
      expect(both(ALACRITTY)).toEqual([rgb("94afde"), rgb("dfb08a")]);
      expect(both(LIGHT)).toEqual([rgb("425984"), rgb("6f4623")]);
      expect(both(NORDIC)).toEqual([rgb("a2bded"), rgb("f0c099")]);
    });

    it("is as before where there are few colours, and plain where it is selected", () => {
      for (const colors of ["16", "none"] as const) {
        const few = { ...ALACRITTY, colors };
        expect(color(few, "keyword")).toMatchObject({ dim: true, fg: null });
        expect(color(few, "string")).toEqual(color(few, "text"));
      }
      expect(color(NORDIC, "keyword", "selected").fg).toBe(null);
      expect(color(NORDIC, "string", "selected").fg).toBe(null);
      expect(color(NORDIC, "comment").italic).toBe(true);
    });
  });

  it("reverses the marked row in 16 colours and without colours", () => {
    for (const colors of ["16", "none"] as const) {
      const plain = { ...ALACRITTY, colors };
      expect(color(plain, "needs", "marked")).toMatchObject({ reverse: true, fg: null, bg: null });
      expect(color(plain, "quiet")).toMatchObject({ dim: true, fg: null });
      expect(color(plain, "needs").fg).toBe(colors === "16" ? 5 : null);
    }
  });
});
