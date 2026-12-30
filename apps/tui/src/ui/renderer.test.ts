import { describe, expect, it } from "vite-plus/test";

import { forcedFrom } from "./adapt.ts";
import { icon } from "./icons.ts";
import { createTestScreen, mouse } from "./testing.ts";

describe("renderer", () => {
  it("draws a key at once and data at most thirty times a second", () => {
    const screen = createTestScreen({ columns: 20, rows: 2 });
    let count = 0;
    screen.renderer.setView((surface) => void surface.text(0, 0, `count ${count}`));
    screen.send();
    expect(screen.text()).toBe("count 0\n");
    for (let i = 0; i < 100; i++) {
      count++;
      screen.renderer.request("data");
      screen.advance(1);
    }
    expect(screen.frames.length).toBeLessThanOrEqual(5);
    count = 500;
    screen.renderer.request("input");
    expect(screen.row(0)).toBe("count 500");
  });

  it("writes nothing when nothing changed, but moves the cursor", () => {
    const screen = createTestScreen({ columns: 20, rows: 2 });
    let x = 3;
    screen.renderer.setView((surface) => {
      surface.text(0, 0, "same");
      surface.cursor(x, 1);
    });
    screen.send();
    const before = screen.frames.length;
    screen.renderer.request("input");
    screen.send();
    expect(screen.frames.length).toBe(before);
    x = 4;
    screen.renderer.request("input");
    screen.send();
    expect(screen.frames.slice(before)).toEqual([""]);
    expect(screen.cursor).toEqual({ x: 4, y: 1 });
  });

  it("skips frames while the terminal is behind and then shows the newest state", () => {
    const screen = createTestScreen({ columns: 20, rows: 1 });
    let count = 0;
    let drawn = 0;
    screen.renderer.setView((surface) => {
      drawn++;
      surface.text(0, 0, `count ${count}`);
    });
    screen.send();
    screen.block(true);
    for (count = 1; count < 50; count++) {
      screen.renderer.request("input");
      screen.send();
    }
    expect(drawn).toBe(2);
    screen.block(false);
    expect(screen.text()).toBe("count 50");
  });

  it("paints a ground only against that of the terminal", () => {
    const screen = createTestScreen({ columns: 10, rows: 2, theme: { assume: "dark" } });
    screen.renderer.setView((surface) => {
      surface.text(0, 0, "text");
    });
    expect(screen.cell(9, 1).sequence).toBe("0");
    screen.renderer.configure({ theme: { assume: "light" } });
    expect(screen.cell(9, 1).sequence).toContain("48;2;252;252;253");
    expect(screen.cell(0, 0).sequence).toBe("0;38;2;32;33;39;48;2;252;252;253");
    screen.renderer.configure({ theme: {} });
    expect(screen.cell(9, 1).sequence).toBe("0");
  });

  it("shows every form in any terminal", () => {
    const sequences = (["true", "256", "16", "none"] as const).map((colors) => {
      const screen = createTestScreen({ columns: 10, rows: 1, force: { colors, ascii: true } });
      screen.renderer.setView((surface) => {
        surface.text(0, 0, [icon("working")]);
      });
      expect(screen.text()).toBe("*");
      return screen.cell(0, 0).sequence;
    });
    expect(sequences).toEqual(["0;38;2;92;196;221", "0;38;5;74", "0;36", "0"]);
    expect(forcedFrom({ T3_TUI_COLORS: "16", T3_TUI_ASCII: "1" })).toEqual({
      colors: "16",
      ascii: true,
    });
  });

  it("fills a resized terminal completely", () => {
    const screen = createTestScreen({ columns: 30, rows: 3 });
    screen.renderer.setView((surface) => surface.rule(1, [{ text: `${surface.width} wide` }]));
    screen.resize(20, 4);
    expect(screen.text()).toBe("\n 20 wide ───────────\n\n");
  });

  it("asks the area on top first, and keeps a drag where it began", () => {
    const screen = createTestScreen({ columns: 20, rows: 5 });
    const seen: Array<string> = [];
    screen.renderer.setView((surface) => {
      surface.hit({ x: 0, y: 0, width: 20, height: 5 }, (event) => {
        seen.push(`page ${event.action} ${event.x},${event.y}`);
      });
      surface
        .sub({ x: 2, y: 1, width: 10, height: 2 })
        .hit({ x: 1, y: 1, width: 4, height: 1 }, (event) => {
          if (event.action.startsWith("wheel")) return false;
          seen.push(`row ${event.action} ${event.x},${event.y}`);
          return true;
        });
    });
    screen.send(mouse("press", 4, 2), mouse("drag", 9, 4), mouse("release", 0, 0));
    screen.send(mouse("wheel-down", 4, 2));
    expect(seen).toEqual([
      "row press 1,0",
      "row drag 6,2",
      "row release -3,-2",
      "page wheel-down 4,2",
    ]);
  });

  it("shows what is hidden as dots, and a selection still copies it", () => {
    const chosen: Array<string> = [];
    const screen = createTestScreen({
      columns: 30,
      rows: 2,
      onSelect: (text) => chosen.push(text),
    });
    let mail = "kim@judo.club";
    screen.renderer.setView((surface) => {
      surface.selectable({ x: 0, y: 0, width: 30, height: 2 });
      surface.text(0, 0, `日本 ${mail} 語`);
    });
    screen.send();
    const seen: Array<ReadonlyArray<string>> = [];
    screen.renderer.configure({
      hide: (rows) => {
        seen.push(rows);
        return rows.flatMap((row, y) =>
          [...row.matchAll(/\S+@\S+/gu)].map(({ index, 0: { length } }) => ({
            x: index,
            y,
            width: length,
          })),
        );
      },
    });
    screen.send();
    expect(screen.row(0)).toBe("日本 ••••••••••••• 語");
    expect(seen[0]![0]).toHaveLength(30);
    // Another address of the same length leaves no trace on the screen.
    mail = "jo.@judo.club";
    const { length } = screen.frames;
    screen.renderer.request("input");
    screen.send();
    expect(screen.frames).toHaveLength(length);
    screen.send(mouse("press", 5, 0), mouse("drag", 17, 0), mouse("release", 17, 0));
    expect(chosen).toEqual(["jo.@judo.club"]);
    screen.renderer.configure({ hide: null });
    screen.send();
    expect(screen.row(0)).toBe("日本 jo.@judo.club 語");
  });

  it("never hides half of a wide character", () => {
    const screen = createTestScreen({ columns: 10, rows: 1 });
    screen.renderer.setView((surface) => void surface.text(0, 0, "a日本b"));
    screen.renderer.configure({ hide: () => [{ x: 2, y: 0, width: 2 }] });
    screen.send();
    expect(screen.row(0)).toBe("a••••b");
  });

  it("turns a frame into plain text, writes only what is new of it, and hides in that text", () => {
    const screen = createTestScreen({ columns: 30, rows: 3 });
    let title = "日本 timer";
    screen.renderer.setView((surface) => {
      surface.text(0, 0, "│");
      surface.text(2, 0, [{ text: title, style: { bold: true } }]);
      surface.text(2, 2, "kim@judo.club");
      surface.cursor(2, 2);
    });
    screen.renderer.configure({
      plain: ({ rows, cursor }) => ({
        rows: rows.map((cells) => cells.join("").replaceAll("│", "").trim()).filter(Boolean),
        cursor: cursor && { x: 0, y: 1 },
      }),
    });
    screen.send();
    expect(screen.text().trimEnd()).toBe("日本 timer\nkim@judo.club");
    expect(screen.cursor).toMatchObject({ x: 0, y: 1 });
    expect(screen.cell(2, 0).text).toBe("日");
    title = "日本 timers";
    const before = screen.frames.length;
    screen.renderer.request("input");
    screen.send();
    expect(screen.frames.slice(before).join("")).toContain("s");
    expect(screen.frames.slice(before).join("")).not.toContain("timer");
    screen.renderer.configure({ hide: () => [{ x: 0, y: 1, width: 13 }] });
    screen.send();
    expect(screen.row(1)).toBe("•••••••••••••");
    screen.renderer.configure({ plain: null, hide: null });
    screen.send();
    expect(screen.row(0)).toBe("│ 日本 timers");
  });
});
