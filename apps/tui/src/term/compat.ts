// oxlint-disable effecttsgo/node-builtin-import -- a small program for people and for our own recordings
/**
 * What does this terminal do? `compat` shows its answers and every key as it arrives. `compat --json FILE` writes the
 * answers and leaves, `--record FILE` also keeps every byte for the parser's fixtures.
 */
import * as NodeFS from "node:fs";
import { openTerminal } from "./terminal.ts";
import type { CellStyle, TerminalEvent } from "./types.ts";
import { NAME as PROGRAM } from "../name.ts";

const option = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? null : (process.argv[at + 1] ?? null);
};
const jsonFile = option("json");
const recordFile = option("record");

const terminal = openTerminal(
  recordFile === null
    ? {}
    : {
        trace: (direction, bytes) => {
          if (direction === "in")
            NodeFS.appendFileSync(
              recordFile,
              `${JSON.stringify(Buffer.from(bytes).toString("latin1"))}\n`,
            );
        },
      },
);

const PLAIN: CellStyle = {
  fg: null,
  bg: null,
  bold: false,
  dim: false,
  italic: false,
  reverse: false,
  strike: false,
  underline: "none",
  link: null,
};
const log: Array<string> = [];
let typedText = "";
let message = "";
/** Eight by eight pixels of red and blue. */
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAfklEQVR42g3JQQEAIQgAwWuCTSDHfqQJNpEm2ESbeM53vo/buMZ17uAmd3EP9/vYjW1sZw92shf7sF9Uo4xyalBJLepQL2ZjGtOZg5nMxTzMF9EII5wYRBKLOMSL3uhGd/qgJ33RD/2FNtRQRwea6EIP+kIaYogjA0lkIQf5AUgzVkEX9BEVAAAAAElFTkSuQmCC",
  "base64",
);
let picture: "none" | "new" | "shown" = "none";

const describe = (event: TerminalEvent): string => {
  if (event.type === "key") {
    const held = (["ctrl", "alt", "shift"] as const).filter((name) => event[name]);
    return `key ${[...held, event.key].join("+")}${event.text === null ? "" : ` types ${JSON.stringify(event.text)}`}`;
  }
  if (event.type === "mouse")
    return `mouse ${event.action} ${event.button ?? ""} ${event.x},${event.y} clicks ${event.clicks}${event.shift ? " shift" : ""}${event.ctrl ? " ctrl" : ""}`;
  if (event.type === "paste")
    return `paste ${event.text.length} characters ${JSON.stringify(event.text.slice(0, 60))}`;
  return Object.values(event).join(" ");
};

function draw(): void {
  const { encode, capabilities, columns, rows } = terminal;
  let frame = encode.clear();
  let y = 0;
  const row = (text: string, style: CellStyle = PLAIN) => {
    if (y >= rows - 1) return;
    frame += `${encode.moveTo(0, y++)}${encode.style(style, null)}${text.slice(0, columns)}${encode.style(null, style)}`;
  };
  row(
    "compat: ^Q quit  F2 copy  F3 notify  F4 progress  F5 editor  F6 crash  F7 title  F8 crash later  F9 image",
    {
      ...PLAIN,
      bold: true,
    },
  );
  const facts = Object.entries(capabilities).map(
    ([name, value]) => `${name} ${name === "palette" && value ? "read" : JSON.stringify(value)}`,
  );
  let line = "";
  for (const fact of facts) {
    if (line.length + fact.length + 3 > columns) {
      row(line);
      line = "";
    }
    line += `${fact} · `;
  }
  row(line);
  row(
    `answers ${terminal.answers.version ?? "no version"} · round trip ${terminal.roundTrip?.toFixed(0) ?? "?"} ms · ${columns}x${rows}`,
  );
  frame += encode.moveTo(0, y++);
  for (let index = 0; index < Math.min(columns, 64); index++) {
    const style: CellStyle = { ...PLAIN, bg: [index * 4, 90, 255 - index * 4] };
    frame += `${encode.style(style, null)} ${encode.style(null, style)}`;
  }
  row("curly underline, link", { ...PLAIN, underline: "curly", link: "https://example.com/ä?a=1" });
  row(message);
  const space = Math.max(0, rows - y - 1);
  for (const entry of log.slice(-space)) row(entry);
  if (picture !== "none" && capabilities.images === "kitty") {
    if (picture === "new") frame += encode.image.transmit(7, PICTURE);
    picture = "shown";
    frame += encode.image.place(7, { x: columns - 22, y: rows - 12, width: 20, height: 10 });
  }
  frame += `${encode.moveTo(0, rows - 1)}> ${typedText.slice(-(columns - 4))}`;
  const width = Math.min(columns - 1, 2 + [...typedText].length);
  terminal.writeFrame(frame, { x: width, y: rows - 1, shape: "bar" });
}

const say = (text: string) => {
  message = text;
  draw();
};

async function act(key: string): Promise<void> {
  if (key === "f2") say(`copied: ${await terminal.copy("t3 terminal ✓ äöü")}`);
  if (key === "f3") {
    terminal.notify(PROGRAM, "A notification from compat", "compat");
    say("notified");
  }
  if (key === "f4") {
    terminal.progress(42);
    say("progress 42 %");
  }
  if (key === "f5") {
    const editor = process.env.EDITOR ?? "vi";
    const { spawn } = await import("node:child_process");
    const code = await terminal.suspend(
      () =>
        new Promise((resolve) => {
          const child = spawn("sh", ["-c", editor], { stdio: "inherit" });
          child.on("close", resolve);
          child.on("error", () => resolve("missing"));
        }),
    );
    say(`editor ended with ${String(code)}`);
  }
  if (key === "f6") throw new Error("This error must be readable after leaving.");
  if (key === "f8")
    process.nextTick(() => {
      throw new Error("This one as well.");
    });
  if (key === "f9") {
    const show = picture === "none";
    picture = show ? "new" : "none";
    say(show ? `image: ${terminal.capabilities.images ?? "not possible"}` : "image removed");
    if (!show && terminal.capabilities.images === "kitty")
      terminal.writeFrame(terminal.encode.image.remove(7), null);
  }
  if (key === "f7") terminal.setTitle(`(3) ${PROGRAM} ✓`);
}

const report = () => ({
  term: process.env.TERM ?? null,
  roundTrip: terminal.roundTrip,
  capabilities: terminal.capabilities,
  answers: {
    ...terminal.answers,
    modes: Object.fromEntries(terminal.answers.modes),
    termcap: Object.fromEntries(terminal.answers.termcap),
    palette: Object.fromEntries(terminal.answers.palette),
    widths: Object.fromEntries(terminal.answers.widths),
  },
});

terminal.onDrain(draw);
terminal.onEvent((event) => {
  log.push(describe(event));
  if (event.type === "key") {
    if (event.ctrl && event.key === "q") {
      terminal.restore();
      if (jsonFile !== null)
        NodeFS.writeFileSync(jsonFile, `${JSON.stringify({ ...report(), log }, null, 2)}\n`);
      process.exit(0);
    }
    if (event.key === "backspace") typedText = typedText.slice(0, -1);
    else if (event.text !== null) typedText += event.text;
    if (recordFile === null) void act(event.key);
  }
  if (event.type === "paste") typedText += event.text.replaceAll("\n", "⏎");
  draw();
});
draw();
