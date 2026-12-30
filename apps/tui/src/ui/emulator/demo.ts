// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- a plain script
/**
 * Runs a program in the emulator inside of a real terminal: `emulator-demo htop`. Needs `script` for its pty.
 * Ctrl+T ends it. MEASURE=1 prints what starting and 200,000 lines cost instead.
 */
import * as NodeChildProcess from "node:child_process";

import { openTerminal } from "../../term/terminal.ts";
import { createRenderer } from "../renderer.ts";
import { TEST_CAPABILITIES } from "../testing.ts";
import { createEmulator } from "./emulator.ts";

async function measure() {
  const since = (start: number) => `${(performance.now() - start).toFixed(1)} ms`;
  const options = { columns: 120, rows: 37, capabilities: TEST_CAPABILITIES, onReply: () => {} };
  let start = performance.now();
  const emulator = await createEmulator(options);
  emulator.lines();
  console.log(`start: ${since(start)}`);
  start = performance.now();
  (await createEmulator(options)).close();
  console.log(`a second one: ${since(start)}`);
  let flood = "";
  for (let i = 0; i < 200_000; i++)
    flood += `\x1b[32m${i}\x1b[0m src/clock/useMatchClock.ts:\x1b[1;34m${i % 400}\x1b[0m compiled, größer 日本\r\n`;
  start = performance.now();
  let longest = 0;
  for (let i = 0; i < flood.length; i += 65_536) {
    const chunk = performance.now();
    emulator.write({ data: flood.slice(i, i + 65_536), reset: false, answer: true });
    emulator.lines();
    longest = Math.max(longest, performance.now() - chunk);
  }
  console.log(
    `200,000 lines, ${(flood.length / 1e6).toFixed(0)} MB, drawn every 64 kB: ${since(start)}, longest step ${longest.toFixed(1)} ms`,
  );
  console.log(`memory: ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
}

async function run(command: string) {
  const terminal = openTerminal();
  const renderer = createRenderer(terminal);
  const size = () => ({ columns: terminal.columns, rows: terminal.rows - 2 });
  const { columns, rows } = size();
  const sized = `stty cols ${columns} rows ${rows}; ${command}`;
  const shell = NodeChildProcess.spawn("script", ["-qfc", sized, "/dev/null"], {
    env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
  });
  const emulator = await createEmulator({
    ...size(),
    capabilities: renderer.capabilities,
    onReply: (data) => shell.stdin.write(data),
  });
  const leave = () => {
    renderer.stop();
    terminal.restore();
    shell.kill();
    process.exit(0);
  };
  shell.on("exit", leave);
  shell.stdout.setEncoding("utf8");
  shell.stdout.on("data", (data: string) => {
    emulator.write({ data, reset: false, answer: true });
    renderer.request("data");
  });
  renderer.setView((surface) => {
    surface.text(0, 0, "━".repeat(surface.width), { ink: "accent" });
    const area = { x: 0, y: 1, width: surface.width, height: rows };
    const page = surface.sub(area);
    emulator.lines().forEach((line, y) => page.line(y, line));
    const cursor = emulator.cursor();
    if (cursor) page.cursor(cursor.x, cursor.y, cursor.shape);
    page.hit({ x: 0, y: 0, width: area.width, height: rows }, (event) => {
      const data = emulator.mouse(event);
      if (data !== null) shell.stdin.write(data);
      else if (event.action === "wheel-up") emulator.scroll(-3);
      else if (event.action === "wheel-down") emulator.scroll(3);
      renderer.request("input");
    });
    if (!emulator.takesMouse()) surface.selectable(area);
    surface.text(1, surface.height - 1, [
      { text: "^T", style: { bold: true } },
      { text: ` leave   ↑ ${emulator.scrolled().above} lines`, style: { ink: "quiet" } },
    ]);
  });
  terminal.onEvent((event) => {
    if (event.type === "changed") emulator.setCapabilities(renderer.capabilities);
    if (event.type === "paste") shell.stdin.write(emulator.paste(event.text));
    if (event.type !== "key") return;
    if (event.ctrl && event.key === "t") leave();
    emulator.scrollToEnd();
    shell.stdin.write(emulator.key(event));
  });
}

if (process.env.MEASURE) await measure();
else await run(process.argv.slice(2).join(" ") || "bash");
