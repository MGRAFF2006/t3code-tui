import { describe, expect, it } from "vite-plus/test";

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
});
