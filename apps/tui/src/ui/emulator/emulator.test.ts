import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { Capabilities } from "../../term/types.ts";
import { createTestScreen, key, mouse, TEST_CAPABILITIES } from "../testing.ts";
import { createEmulator, type Emulator } from "./emulator.ts";
import { serveEmulator } from "./testing.ts";

const ESC = String.fromCharCode(27);
const CSI = `${ESC}[`;
let stopServing = () => {};
beforeAll(() => {
  stopServing = serveEmulator();
});
afterAll(() => stopServing());

const start = async (columns: number, rows: number, capabilities: Partial<Capabilities> = {}) => {
  const replies: Array<string> = [];
  const all = { ...TEST_CAPABILITIES, ...capabilities };
  const emulator = await createEmulator({
    columns,
    rows,
    capabilities: all,
    onReply: (data) => replies.push(data),
  });
  const screen = createTestScreen({ columns, rows, capabilities: all });
  screen.renderer.setView((surface) => {
    emulator.lines().forEach((line, y) => surface.line(y, line));
    const cursor = emulator.cursor();
    if (cursor) surface.cursor(cursor.x, cursor.y, cursor.shape);
    surface.selectable({ x: 0, y: 0, width: columns, height: rows });
  });
  const write = (data: string, more: { reset?: boolean; answer?: boolean } = {}) => {
    emulator.write({ data, reset: false, answer: true, ...more });
    screen.renderer.request("input");
    screen.send();
  };
  return { emulator, screen, write, replies };
};
const on = (emulator: Emulator, modes: string) =>
  emulator.write({ data: `${CSI}?${modes}h`, reset: false, answer: false });

describe("emulator", () => {
  it("shows what a program draws, in the colours of the terminal", async () => {
    const { screen, write } = await start(20, 4);
    write(
      `plain ${CSI}1;31mred${CSI}0m ${CSI}7mswap${CSI}0m\r\n日本語 🥋|\r\n${CSI}38;2;1;2;3;44mown${CSI}0m`,
    );
    expect(screen.text()).toBe("plain red swap\n日本語 🥋|\nown\n");
    expect(screen.cell(0, 0).sequence).toBe("0");
    expect(screen.cell(6, 0).sequence).toBe("0;1;31");
    expect(screen.cell(10, 0).sequence).toBe("0;7");
    expect(screen.cell(0, 2).sequence).toBe("0;38;2;1;2;3;44");
    expect(screen.cursor).toMatchObject({ x: 3, y: 2, shape: "block" });
  });

  it("knows the last command where the shell marks it, also after the history, a new width and dropped rows", async () => {
    const { emulator, write } = await start(20, 4);
    const mark = (kind: string) => `${ESC}]133;${kind}\x07`;
    const run = (name: string, output: string) =>
      `${mark("A")}$ ${mark("B")}${name}\r\n${mark("C")}${output}\r\n${mark("D;0")}`;
    expect(emulator.lastCommand()).toBeNull();
    write(`${run("one", "1")}${run("two", "2\r\n2")}${mark("A")}$ ${mark("B")}`, { reset: true });
    const text = () => {
      const [from, to] = emulator.lastCommand()!;
      return emulator.textOf(from, to);
    };
    expect(text()).toBe("$ two\n2\n2");
    write(`three\r\n${mark("C")}`);
    write("running");
    expect(text()).toBe("$ three\nrunning");
    write(`\r\n${mark("D;1")}${mark("A")}$ ${mark("B")}`);
    expect(text()).toBe("$ three\nrunning");
    emulator.resize(40, 6);
    expect(text()).toBe("$ three\nrunning");
  });

  it("has no text for rows that were cleared away, and does not fail over them", async () => {
    const { emulator, write } = await start(10, 4);
    write(Array.from({ length: 50 }, (_, row) => `row ${row}`).join("\r\n"));
    expect(emulator.textOf(40, 41)).toBe("row 40\nrow 41");
    write("", { reset: true });
    expect(emulator.textOf(40, 41)).toBe("");
    expect(emulator.textOf(2, 90).trim()).toBe("");
    expect(emulator.rows().join("").trim()).toBe("");
    write(`${CSI}?1049hfull`);
    expect(emulator.textOf(40, 40)).toBe("");
    emulator.resize(5, 2);
    expect(emulator.textOf(3, 3)).toBe("");
  });

  it("uses the last column and copies wrapped rows as one", async () => {
    const { screen, write } = await start(10, 4);
    write("0123456789abc\r\nnext");
    expect(screen.text()).toBe("0123456789\nabc\nnext\n");
    screen.send(mouse("press", 8, 0), mouse("drag", 1, 2), mouse("release", 1, 2));
    expect(screen.renderer.selection.text()).toBe("89abc\nne");
  });

  it("scrolls back, and gives an editor its own screen", async () => {
    const { emulator, screen, write } = await start(10, 3);
    write(Array.from({ length: 20 }, (_, i) => `row ${i}`).join("\r\n"));
    expect(emulator.scrolled()).toEqual({ above: 17, below: 0 });
    emulator.scroll(-5);
    screen.renderer.request("input");
    expect(screen.text()).toBe("row 12\nrow 13\nrow 14");
    expect(emulator.cursor()).toBeNull();
    emulator.scrollToEnd();
    write(`${CSI}?1049h${CSI}Hedit`);
    expect(emulator.isFullScreen()).toBe(true);
    expect(screen.row(0)).toBe("edit");
    write(`${CSI}?1049l`);
    expect(screen.row(2)).toBe("row 19");
    expect(emulator.textOf(0, 1)).toBe("row 0\nrow 1");
    expect(emulator.rows()[7]).toBe("row 7");
    expect(emulator.rows()).toHaveLength(20);
  });

  it("answers a program only while it waits", async () => {
    const { replies, write } = await start(10, 3);
    write(`ab${CSI}6n`, { answer: false });
    write(`x${CSI}6n`, { reset: true });
    expect(replies).toEqual([]);
    write(`${CSI}6n`);
    expect(replies).toEqual([`${CSI}1;2R`]);
  });

  it("holds an unfinished picture back", async () => {
    const { screen, write } = await start(10, 1);
    write("old");
    write(`${CSI}?2026h\rnew`);
    expect(screen.text()).toBe("old");
    write(`${CSI}?2026l`);
    expect(screen.text()).toBe("new");
  });

  it("sends keys in the form the program asked for", async () => {
    const { emulator } = await start(10, 3);
    const sent = (name: string) => emulator.key(key(name));
    expect(["a", "A", "ä", "space", "enter", "backspace", "tab"].map(sent)).toEqual([
      "a",
      "A",
      "ä",
      " ",
      "\r",
      "\x7f",
      "\t",
    ]);
    expect(["ctrl+c", "ctrl+t", "ctrl+space", "ctrl+["].map(sent)).toEqual([
      "\x03",
      "\x14",
      "\0",
      ESC,
    ]);
    expect(["escape", "alt+b", "shift+tab", "f5"].map(sent)).toEqual([
      ESC,
      `${ESC}b`,
      `${CSI}Z`,
      `${CSI}15~`,
    ]);
    expect([sent("up"), sent("ctrl+left")]).toEqual([`${CSI}A`, `${CSI}1;5D`]);
    on(emulator, "1");
    expect(sent("up")).toBe(`${ESC}OA`);
    emulator.write({ data: `${CSI}>1u`, reset: false, answer: true });
    expect(sent("ctrl+c")).toBe(`${CSI}99;5u`);
    expect(emulator.key({ ...key("a"), text: "日本" })).toBe("日本");
  });

  it("marks pasted text and focus only for programs that want it", async () => {
    const { emulator } = await start(10, 3);
    expect(emulator.paste("one\ntwo")).toBe("one\rtwo");
    expect(emulator.focus(true)).toBe("");
    on(emulator, "2004");
    on(emulator, "1004");
    expect(emulator.paste(`a${ESC}[201~b`)).not.toContain(`a${ESC}[201~b`);
    expect(emulator.paste("one")).toBe(`${CSI}200~one${CSI}201~`);
    expect(emulator.focus(false)).toBe(`${CSI}O`);
  });

  it("passes the mouse on when asked, and turns the wheel into arrows in a pager", async () => {
    const { emulator } = await start(80, 24);
    expect(emulator.mouse(mouse("press", 4, 2))).toBeNull();
    expect(emulator.mouse(mouse("wheel-up", 4, 2))).toBeNull();
    on(emulator, "1049");
    expect(emulator.mouse(mouse("wheel-down", 4, 2))).toBe(`${CSI}B`.repeat(3));
    on(emulator, "1002;1006");
    expect(emulator.takesMouse()).toBe(true);
    expect(emulator.mouse(mouse("press", 4, 2))).toBe(`${CSI}<0;5;3M`);
    expect(emulator.mouse(mouse("drag", 5, 2))).toBe(`${CSI}<32;6;3M`);
    expect(emulator.mouse(mouse("release", 5, 2))).toBe(`${CSI}<0;6;3m`);
    expect(emulator.mouse(mouse("wheel-up", 79, 23))).toBe(`${CSI}<64;80;24M`);
    expect(emulator.mouse(mouse("press", 0, 0, { button: "right" }))).toBe(`${CSI}<2;1;1M`);
  });
});
