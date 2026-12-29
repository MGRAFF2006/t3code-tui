import { describe, expect, it } from "vite-plus/test";

import { createTestScreen, mouse } from "../testing.ts";
import { createDiff } from "../text/diff.ts";
import { createMarkdown, createText } from "../text/markdown.ts";
import type { Line } from "../types.ts";

/** A page of rows that scrolls with the wheel, as the reading page does. */
function pageOf(lines: ReadonlyArray<Line>, columns: number, rows: number) {
  const selected: Array<string> = [];
  const clicks: Array<string> = [];
  const screen = createTestScreen({ columns, rows, onSelect: (text) => selected.push(text) });
  let top = 0;
  screen.renderer.setView((surface) => {
    const area = { x: 0, y: 1, width: columns, height: rows - 2 };
    const body = surface.sub(area);
    surface.text(0, 0, "Title");
    surface.selectable(area);
    surface.hit(area, (event) => {
      if (event.action === "wheel-down") top = Math.min(top + 3, lines.length - rows + 2);
      else if (event.action === "wheel-up") top = Math.max(0, top - 3);
      else clicks.push(`${event.action} ${event.x},${event.y}`);
      screen.renderer.request("input");
    });
    lines.slice(top, top + rows - 2).forEach((line, y) => body.line(y, line));
  });
  screen.send();
  const marked = () => {
    let count = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) if (screen.cell(x, y).paper === "selected") count++;
    return count;
  };
  const drag = (from: readonly [number, number], to: readonly [number, number], clicked = 1) =>
    screen.send(
      mouse("press", ...from, { clicks: clicked }),
      mouse("drag", ...to),
      mouse("release", ...to),
    );
  return { screen, selected, clicks, marked, drag };
}

const answer = (source: string, columns: number) => {
  const block = createMarkdown("a", {
    symbol: { text: "❯" },
    right: [{ text: "14:02" }],
  });
  block.update(source);
  return block.lines(columns);
};

describe("selecting text", () => {
  it("copies without symbol, time and breaks of the screen", () => {
    const source =
      "The drift comes from ticks in the background.\n\n- one two three four five six\n\nEnd.";
    const page = pageOf(answer(source, 32), 32, 12);
    expect(page.screen.text()).toContain(" ❯ The drift comes from   14:02");
    page.drag([0, 1], [31, 9]);
    expect(page.selected).toEqual([source]);
    expect(page.marked()).toBeGreaterThan(40);
    expect(page.screen.cell(1, 1).paper).toBeNull();
    page.screen.click(5, 5);
    expect(page.marked()).toBe(0);
    expect(page.screen.renderer.selection.text()).toBeNull();
  });

  it("is a click if the pointer did not move, and only then", () => {
    const page = pageOf(answer("Some text", 30), 30, 6);
    page.drag([4, 1], [7, 1]);
    expect(page.clicks).toEqual([]);
    page.screen.click(4, 1);
    expect(page.clicks).toEqual(["press 4,0", "release 4,0"]);
    expect(page.marked()).toBe(0);
    expect(page.selected).toEqual(["ome"]);
  });

  it("takes a word with two clicks and a whole line with three, also when they wrap", () => {
    const path = "src/screens/operator/clock/useMatchClock.ts";
    const page = pageOf(createText("a", `See ${path}, then go on`, {}).lines(30), 30, 8);
    page.drag([10, 3], [10, 3], 2);
    page.drag([5, 3], [5, 3], 3);
    expect(page.selected).toEqual([path, `See ${path}, then go on`]);
  });

  it("never takes half of a wide character", () => {
    const page = pageOf(createText("a", "ab日本語cd", { gutter: 0 }).lines(30), 30, 5);
    page.drag([3, 1], [4, 1]);
    expect(page.selected).toEqual(["日本"]);
  });

  it("scrolls while the pointer is held beyond the edge and keeps what went by", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Row number ${i}`).join("\n");
    const page = pageOf(createText("a", text).lines(30), 30, 10);
    page.screen.send(mouse("press", 3, 2), mouse("drag", 20, 9));
    page.screen.advance(1000);
    page.screen.send(mouse("release", 20, 9));
    expect(page.screen.text()).toContain("Row number 39");
    expect(page.selected).toEqual([text.split("\n").slice(1).join("\n")]);
    page.screen.send(mouse("wheel-up", 5, 5));
    expect(page.screen.renderer.selection.text()).toBe(page.selected[0]);
  });

  it("copies one side of a diff, with the exact spaces", () => {
    const patch =
      "@@ -1,2 +1,2 @@\n const a = 1;\n-old\n+const text = f(aaaaaaaa, bbbbbbbbb,  cccccccc, ddddddddd);";
    const diff = createDiff("a", patch, { split: true });
    const page = pageOf(diff.lines(90), 90, 8);
    page.drag([46, 1], [89, 5]);
    expect(page.selected).toEqual([
      "const a = 1;\nconst text = f(aaaaaaaa, bbbbbbbbb,  cccccccc, ddddddddd);",
    ]);
  });
});
