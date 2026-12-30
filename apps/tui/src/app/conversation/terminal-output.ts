/** "Attach terminal output": the end of what a shell of the thread printed, as a piece in the message. */
import { whenBack } from "./came-late.ts";
import type { TerminalRow } from "../../client/areas/terminals/types.ts";
import { ofPiece } from "../../ui/editor/document.ts";
import { icon } from "../../ui/icons.ts";
import { matching } from "../matching.ts";
import { terminalsOf } from "../terminal/known.ts";
import type { App } from "../types.ts";
import { partOf, terminalPiece, type TerminalPart } from "./contexts.ts";
import type { Desk } from "./types.ts";

const LAST = 100;
const PATIENCE_MS = 5_000;

async function endOf(app: App, { ref, id, label }: TerminalRow): Promise<TerminalPart | string> {
  const { createEmulator } = await import("../../ui/emulator/emulator.ts");
  // The size somebody gets who looks at it here, so nothing jumps when they do.
  const size = { columns: process.stdout.columns ?? 80, rows: process.stdout.rows ?? 24 };
  const terminal = app.client.terminal(ref, id, size);
  const emulator = await createEmulator({
    ...(terminal.get().size ?? size),
    capabilities: app.capabilities(),
    // Whoever looks at the terminal answers. A second answer would end up as typed text.
    onReply: () => {},
  });
  let stop = () => {};
  let forget = () => {};
  try {
    const came = await new Promise<boolean>((resolve) => {
      forget = app.clock.later(PATIENCE_MS, () => resolve(false));
      stop = terminal.output((chunk) => {
        emulator.write(chunk);
        resolve(true);
      });
    });
    if (!came) return terminal.get().problem ?? `${label} did not answer.`;
    const rows = emulator.rows();
    const end = rows.findLastIndex((row) => row.trim() !== "") + 1;
    if (end === 0) return `${label} is empty.`;
    const from = Math.max(0, end - LAST);
    return partOf(label, rows.slice(from, end), from + 1);
  } finally {
    forget();
    stop();
    terminal.close();
    emulator.close();
  }
}

async function attach(desk: Desk, row: TerminalRow): Promise<void> {
  const { app, box } = desk;
  const { isHere, isSameBox } = whenBack(desk);
  const part = await app.busy(`Reading ${row.label}`, endOf(app, row));
  if (typeof part === "string") return app.fail(part);
  if (!isSameBox()) return app.fail("The output was not attached, because you went on.");
  if (isHere()) desk.go("write");
  box.put(ofPiece(terminalPiece(part)));
}

export const hasTerminals = ({ app, ref }: Desk) => terminalsOf(app, ref).length > 0;

export function attachOutput(desk: Desk): void {
  const { app, ref } = desk;
  const [only, ...others] = terminalsOf(app, ref);
  if (!only) return;
  if (others.length === 0) return void attach(desk, only);
  app.open({
    kind: "pick",
    title: "Output of which terminal",
    placeholder: "Type to filter",
    enter: "attach",
    empty: "No terminal has this name.",
    rows: (query) =>
      matching(terminalsOf(app, ref), query, ({ label }) => [label]).map((row) => ({
        key: row.id,
        ...(row.running && { icon: icon("working") }),
        title: row.label,
        note: row.folder,
        run: () => void attach(desk, row),
      })),
  });
}
