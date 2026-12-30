/**
 * What stands on the filmed screen, as text. screen.ts LOG COLUMNS ROWS: LOG gets every byte the program writes, each line
 * on stdin is answered with the screen as a line of JSON. The film goes by it, so nothing is filmed that did not happen.
 */
// oxlint-disable effecttsgo/node-builtin-import -- a plain program outside of T3
import * as NodeFS from "node:fs";
import * as NodeReadline from "node:readline";
import { createEmulator } from "../../src/ui/emulator/emulator.ts";
import { serveEmulator } from "../../src/ui/emulator/testing.ts";

const [log, columns, rows] = process.argv.slice(2) as [string, string, string];
serveEmulator();
const make = () =>
  createEmulator({
    columns: Number(columns),
    rows: Number(rows),
    capabilities: {
      colors: "none",
      unicode: true,
      dark: true,
      foreground: null,
      background: null,
      palette: null,
      fullKeyboard: false,
      synchronizedOutput: true,
      styledUnderline: false,
      links: false,
      clipboardWrite: "no",
      notifications: null,
      focusEvents: false,
      progress: false,
      images: null,
      cellPixels: null,
      graphemeWidths: true,
      variationWidths: true,
      pointerShapes: false,
      multiplexer: null,
    },
    // The real terminal answers.
    onReply: () => {},
  });
let emulator = await make();
let decoder = new TextDecoder();
let read = 0;

/** A shorter file is that of a new start. */
async function catchUp() {
  const size = NodeFS.existsSync(log) ? NodeFS.statSync(log).size : 0;
  if (size < read) {
    emulator.close();
    emulator = await make();
    decoder = new TextDecoder();
    read = 0;
  }
  if (size === read) return;
  const file = NodeFS.openSync(log, "r");
  const bytes = new Uint8Array(size - read);
  read += NodeFS.readSync(file, bytes, 0, bytes.length, read);
  NodeFS.closeSync(file);
  emulator.write({ data: decoder.decode(bytes, { stream: true }), reset: false, answer: false });
}
for await (const _ of NodeReadline.createInterface({ input: process.stdin })) {
  await catchUp();
  const lines = emulator.lines().map(({ spans }) =>
    spans
      .map(({ text }) => text)
      .join("")
      .trimEnd(),
  );
  process.stdout.write(`${JSON.stringify(lines.join("\n"))}\n`);
}
