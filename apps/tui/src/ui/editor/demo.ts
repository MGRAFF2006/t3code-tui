/**
 * The text box in a real terminal: `node demo.ts` or `bun demo.ts`. Also shows what an owner has to do.
 * Enter sends, `@` and `$` suggest, ^P adds an image, ^G opens $EDITOR, ^T swaps to a filter, ^Q ends.
 * With DEMO_LOG set, the text of the box is written there on ending, for checks.
 */
// oxlint-disable effecttsgo/node-builtin-import -- a plain script, no Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { openTerminal } from "../../term/terminal.ts";
import type { KeyEvent, TerminalEvent } from "../../term/types.ts";
import { icon } from "../icons.ts";
import { createRenderer } from "../renderer.ts";
import type { Span, Style, Surface } from "../types.ts";
import {
  cleared,
  complete,
  createEditor,
  type Document,
  draw,
  type EditorState,
  filePiece,
  fromFile,
  fromMessage,
  fromText,
  height,
  hidden,
  insert,
  isEmpty,
  letters,
  markedSpans,
  ofPiece,
  pick,
  type Piece,
  plainText,
  sized,
  skillPiece,
  toFile,
  tokenAt,
  update,
  withSent,
} from "./index.ts";

const FILES = [
  "src/clock.ts",
  "src/clock/pause.ts",
  "src/score/board.ts",
  "docs/größe.md",
  "package.json",
];
const SKILLS = ["review", "html", "resume-work"];
const COMMANDS = ["New thread", "Open diff", "Settings", "Usage", "Pull requests", "Rename thread"];
const QUIET: Style = { ink: "quiet" };

const terminal = openTerminal();
const renderer = createRenderer(terminal);
const sent: Array<Document> = [
  fromMessage("Look at [clock.ts](src/clock.ts) and use $review please"),
  fromText("Zwei Zeilen,\ndie zurückkommen"),
];
let message = withSent(
  createEditor({ placeholder: "Ask anything. @ files, $ skills, / commands" }),
  sent,
);
let filter = createEditor({ label: "Filter", placeholder: "a command", multiline: false });
let filtering = false;
/** Where a token begins whose suggestions were closed with Esc. */
let closed = -1;
let marked = 0;
let images = 0;
let note = "";

const current = () => (filtering ? filter : message);
const put = (next: EditorState) => {
  if (filtering) filter = next;
  else message = next;
};

interface Row {
  readonly spans: ReadonlyArray<Span>;
  readonly piece: Piece | null;
}

function rows(): ReadonlyArray<Row> {
  if (filtering)
    return pick(COMMANDS, plainText(filter.document), (name) => [name]).map(({ item, ranges }) => ({
      spans: markedSpans(item, ranges),
      piece: null,
    }));
  const token = tokenAt(message);
  if (token === null || token.start === closed) return [];
  const pieces =
    token.kind === "path"
      ? FILES.map((path) => filePiece(path, `[${NodePath.basename(path)}](${path})`))
      : token.kind === "skill"
        ? SKILLS.map((name) => skillPiece(name))
        : [];
  return pieces
    .map((piece) => ({ piece, ranges: letters(piece.label, token.query) }))
    .filter(({ ranges }) => token.query === "" || ranges.length > 0)
    .map(({ piece, ranges }) => ({ spans: markedSpans(piece.label, ranges), piece }));
}

const count = (text: string): ReadonlyArray<Span> => [{ text, style: QUIET }];

function view(surface: Surface): void {
  const { width } = surface;
  const next = sized(current(), width - 4, surface.height / 3);
  put(next);
  const high = height(next);
  const top = surface.height - 1 - high;
  sent.slice(-Math.max(0, top - 9)).forEach((document, index) => {
    surface.text(1, index, [
      icon("prompt"),
      { text: ` ${toFile(document).replaceAll("\n", " ")}` },
    ]);
  });
  const list = rows();
  marked = Math.max(0, Math.min(marked, list.length - 1));
  list.forEach(({ spans }, index) => {
    const y = top - 1 - list.length + index;
    if (index === marked) surface.paint({ x: 0, y, width, height: 1 }, { paper: "marked" });
    surface.text(3, y, spans);
  });
  const { above, below } = hidden(next);
  surface.rule(top - 1, count(note), above > 0 ? count(`↑ ${above} lines`) : []);
  surface.text(1, top, [{ ...icon("prompt"), style: { ink: "accent" } }]);
  const rect = { x: 3, y: top, width: width - 4, height: high };
  draw(next, surface.sub(rect), true);
  surface.hit(rect, (event) => send(event));
  surface.text(
    1,
    surface.height - 1,
    `${below > 0 ? `↓ ${below} more  ` : ""}Enter send  ^J new line  ^G $EDITOR  ^Q quit`,
    QUIET,
  );
}

function send(event: TerminalEvent): boolean {
  const step = update(current(), event);
  if (step.state.document !== current().document) note = "";
  put(step.state);
  if (step.copy !== null) {
    note = `copied ${step.copy.length} characters`;
    void terminal.copy(step.copy);
  }
  return step.handled;
}

async function openEditor(): Promise<void> {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-message-"));
  const path = NodePath.join(folder, "message.md");
  NodeFS.writeFileSync(path, toFile(message.document), { mode: 0o600 });
  await terminal.suspend(
    () =>
      new Promise<void>((resolve) => {
        const command = `${process.env.EDITOR ?? "nano"} "$1"`;
        NodeChildProcess.spawn("sh", ["-c", command, "sh", path], { stdio: "inherit" }).on(
          "close",
          () => resolve(),
        );
      }),
  );
  message = fromFile(message, NodeFS.readFileSync(path, "utf8"));
  NodeFS.rmSync(folder, { recursive: true });
  renderer.request("input");
}

function quit(): void {
  renderer.stop();
  terminal.restore();
  if (process.env.DEMO_LOG)
    NodeFS.writeFileSync(
      process.env.DEMO_LOG,
      `${JSON.stringify({ text: plainText(message.document), shown: toFile(message.document), sent: sent.slice(2).map(plainText) })}\n`,
    );
  process.exit(0);
}

function accept(): boolean {
  const piece = rows()[marked]?.piece;
  const token = tokenAt(message);
  if (!piece || token === null) return false;
  message = complete(message, token, piece);
  return true;
}

function submit(): void {
  if (isEmpty(message.document)) return;
  sent.push(message.document);
  message = withSent(cleared(message), sent);
}

/** The owner's keys come first only while its list is open. */
function onKey(event: KeyEvent): void {
  const list = rows();
  const plain = !event.ctrl && !event.shift && !event.alt;
  if (list.length > 0 && plain) {
    if (event.key === "up" || event.key === "down") {
      marked += event.key === "up" ? -1 : 1;
      return;
    }
    if (event.key === "escape") {
      closed = tokenAt(message)?.start ?? -1;
      return;
    }
    if ((event.key === "enter" || event.key === "tab") && !filtering && accept()) return;
  }
  if (send(event)) {
    marked = 0;
    if (tokenAt(message) === null) closed = -1;
    return;
  }
  if (event.key === "enter" && !filtering) submit();
  if (!event.ctrl) return;
  if (event.key === "q") quit();
  if (event.key === "t") filtering = !filtering;
  if (event.key === "g") void openEditor();
  if (event.key === "p") {
    images += 1;
    const label = `[Image ${images}: foto.png]`;
    message = insert(
      message,
      ofPiece({ id: `image-${images}`, kind: "image", label, text: label, data: "foto.png" }),
    );
  }
}

terminal.onEvent((event) => {
  if (event.type === "key") onKey(event);
  else if (event.type === "paste") send(event);
  renderer.request("input");
});
renderer.setView(view);
