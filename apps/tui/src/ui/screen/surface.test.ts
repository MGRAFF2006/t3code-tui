import { describe, expect, it } from "vite-plus/test";

import { createTestScreen } from "../testing.ts";
import type { Surface } from "../types.ts";

const show = (columns: number, rows: number, draw: (surface: Surface) => void) => {
  const screen = createTestScreen({ columns, rows });
  screen.renderer.setView(draw);
  screen.send();
  return screen;
};

describe("surface", () => {
  it("cuts the left side of a line and never the right", () => {
    const line = {
      spans: [{ text: "Größere Anzeige für 日本語 names" }],
      right: [{ text: "38m", style: { ink: "quiet" as const } }],
    };
    const screen = show(24, 1, (surface) => surface.line(0, line));
    expect(screen.text()).toBe("Größere Anzeige fü… 38m");
    expect(screen.cell(20, 0)).toMatchObject({ text: "3", ink: "quiet" });
  });

  it("sets words into a rule", () => {
    const screen = show(30, 3, (surface) => {
      surface.rule(0, [{ text: "Working" }], [{ text: "Opus" }]);
      surface.rule(1, [{ text: "Not enough room for all of this" }], [{ text: "Opus" }]);
      surface.rule(2);
    });
    expect(screen.text().split("\n")).toEqual([
      " Working ─────────────── Opus",
      " Not enough room fo… ─── Opus",
      "─".repeat(30),
    ]);
  });

  it("keeps the marked row behind text and cuts what is scrolled away", () => {
    const screen = show(12, 3, (surface) => {
      surface.line(1, { spans: [{ text: "marked" }], paper: "marked" });
      const block = surface.sub({ x: 0, y: -1, width: 12, height: 2 });
      block.text(0, 0, "hidden");
      block.text(8, 1, "日本語");
    });
    expect(screen.text()).toBe("        日…\nmarked\n");
    expect(screen.cell(2, 1).paper).toBe("marked");
    expect(screen.cell(11, 1).paper).toBe("marked");
  });

  it("leaves no half of a wide character", () => {
    const screen = show(8, 1, (surface) => {
      surface.text(0, 0, "日本語");
      surface.text(1, 0, "x");
      surface.text(4, 0, "y");
    });
    expect(screen.text()).toBe(" x本y");
  });
});
