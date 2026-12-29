// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- a plain script
/**
 * The program that bench/bench.py measures: forty threads, a conversation of 200 or 2,000 messages, a line to type in
 * and, with STREAM=1, 200 tokens a second. The same as in the technology trial, but with the real drawing layer.
 */
import * as NodeFS from "node:fs";

import { openTerminal } from "../term/terminal.ts";
import { icon, type SymbolName } from "./icons.ts";
import { createRenderer } from "./renderer.ts";
import { createMarkdown, createText } from "./text/markdown.ts";
import type { Block, Line, Style, Surface } from "./types.ts";

interface Fixture {
  readonly threads: ReadonlyArray<{ title: string; state: string; age: string }>;
  readonly messages: ReadonlyArray<{ role: "user" | "agent"; md: string }>;
}
const fixture = JSON.parse(NodeFS.readFileSync(process.env.FIX!, "utf8")) as Fixture;
const SYMBOLS: Record<string, SymbolName> = {
  working: "working",
  input: "input",
  woken: "woke",
  done: "done",
};
const QUIET: Style = { ink: "quiet" };
const EMPTY: Line = { spans: [] };

const blocks = fixture.messages.map(({ role, md }, i): Block => {
  if (role === "user")
    return createText(`${i}`, md, {
      symbol: icon("prompt", { bold: true }),
      right: [{ text: "14:02", style: QUIET }],
      style: { bold: true },
    });
  const block = createMarkdown(`${i}`);
  block.update(md);
  return block;
});
const answer = createMarkdown("answer");
let source = fixture.messages.at(-1)!.md;
answer.update(source, true);
blocks[blocks.length - 1] = answer;

const terminal = openTerminal();
const renderer = createRenderer(terminal);
let typed = "";
let fromEnd = 0;

/** Only what is in sight is laid out. */
function rowsAt(width: number, height: number): Array<Line> {
  const rows: Array<Line> = [];
  let skip = fromEnd;
  for (let i = blocks.length - 1; i >= 0 && rows.length < height; i--) {
    const lines = blocks[i]!.lines(width);
    const count = lines.length + 1;
    for (let k = count - 1 - Math.min(skip, count); k >= 0 && rows.length < height; k--)
      rows.push(k === lines.length ? EMPTY : lines[k]!);
    skip = Math.max(0, skip - count);
  }
  return rows.reverse();
}

function draw(screen: Surface): void {
  const side = screen.width >= 110 ? 42 : 0;
  fixture.threads.slice(0, side === 0 ? 0 : screen.height - 3).forEach((thread, y) => {
    screen.sub({ x: 0, y: y + 2, width: side, height: 1 }).line(0, {
      spans: [{ text: " " }, icon(SYMBOLS[thread.state]!), { text: ` ${thread.title}` }],
      right: [{ text: thread.age, style: QUIET }],
    });
  });
  for (let y = 0; y < screen.height - 1 && side > 0; y++)
    screen.text(side, y, "│", { ink: "rule" });
  const x = side === 0 ? 0 : side + 1;
  const page = screen.sub({ x, y: 0, width: screen.width - x, height: screen.height });
  const area = { x: 0, y: 2, width: page.width, height: page.height - 5 };
  page.line(0, { spans: [{ text: " Golden score timer drifts", style: { bold: true } }] });
  page.rule(1);
  page.selectable(area);
  page.hit(area, (event) => {
    if (event.action === "wheel-up") fromEnd += 3;
    else if (event.action === "wheel-down") fromEnd = Math.max(0, fromEnd - 3);
    renderer.request("input");
  });
  rowsAt(area.width, area.height).forEach((line, y) => page.line(2 + y, line));
  page.rule(page.height - 3, [
    icon("working"),
    { text: " Working 2m 14s", style: { ink: "working" } },
  ]);
  const shown = typed
    .slice(-(page.width - 6))
    .split("\n")
    .at(-1)!;
  const used = page.text(3, page.height - 2, shown);
  page.text(1, page.height - 2, [icon("prompt", { ink: "accent", bold: true })]);
  page.cursor(3 + used, page.height - 2);
}

terminal.onEvent((event) => {
  if (event.type === "paste") typed += event.text;
  else if (event.type !== "key") return;
  else if (event.ctrl && event.key === "c") {
    renderer.stop();
    terminal.restore();
    process.exit(0);
  } else if (event.key === "backspace") typed = typed.slice(0, -1);
  else typed += event.text ?? "";
  renderer.request("input");
});
renderer.setView(draw);

const WORDS =
  "the timer keeps its own clock so a pause never moves the end of the bout and `advance()` only adds what the referee allowed while **every** display reads from one source".split(
    " ",
  );
let count = 0;
if (process.env.STREAM)
  setInterval(() => {
    for (let i = 0; i < 10; i++) {
      source += `${WORDS[count++ % WORDS.length]} `;
      if (count % 400 === 0)
        source += `\n\n\`\`\`ts\nconst elapsed = now() - startedAt; // ${count}\n\`\`\`\n\n`;
      else if (count % 40 === 0) source += "\n\n";
    }
    answer.update(source, true);
    renderer.request("data");
  }, 50);
