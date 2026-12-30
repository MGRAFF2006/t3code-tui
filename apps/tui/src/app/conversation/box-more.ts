/** Commands of the box without a key of their own, for Ctrl+K. */
import { whenBack } from "./came-late.ts";
import type { ModelChoice } from "../../client/types.ts";
import { type Document, fromText, type Piece } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { edit } from "../../ui/editor/state.ts";
import { PIECE } from "../../ui/editor/cells.ts";
import { matching } from "../matching.ts";
import { fullName, sameModel } from "../options/groups.ts";
import { needing } from "../rights.ts";
import type { App } from "../types.ts";
import { chooseFormat } from "./format-text.ts";
import { deskOf, type Desk } from "./types.ts";

const isWriting = (app: App) => {
  const mode = deskOf(app)?.box.mode();
  return mode === null || (mode !== undefined && mode.kind !== "find");
};

/** The long paste that came last. */
function lastPaste({
  text,
  pieces,
}: Document): { readonly piece: Piece; readonly at: number } | null {
  let at = -1;
  let found: { readonly piece: Piece; readonly at: number } | null = null;
  for (const piece of pieces) {
    at = text.indexOf(PIECE, at + 1);
    if (piece.kind === "text") found = { piece, at };
  }
  return found;
}
async function pasteToFile(desk: Desk): Promise<void> {
  const { app, box, go } = desk;
  const found = lastPaste(box.line().document);
  if (!found) return;
  const { piece } = found;
  const bytes = new TextEncoder().encode(piece.text);
  const { isHere, isSameBox } = whenBack(desk);
  if (!(await box.attach({ name: "pasted-text.txt", bytes }))) return;
  if (!isSameBox())
    return app.fail("The paste is attached as a file, and its text still stands in the message.");
  // The file has its own place in the text by now, so the paste is looked for again.
  const { document } = box.line();
  const index = document.pieces.findIndex(({ id }) => id === piece.id);
  let at = -1;
  for (let nth = 0; nth <= index; nth += 1) at = document.text.indexOf(PIECE, at + 1);
  if (at >= 0) box.change(edit(box.line(), { start: at, end: at + 1 }, fromText("")));
  if (isHere()) go("write");
  app.say("The agent gets it as a file.");
}

function mention(app: App, desk: Desk): void {
  desk.go("write");
  const line = app.page().line?.();
  if (!line) return;
  const { text } = line.state.document;
  const at = line.state.caret.at;
  const gap = at === 0 || /\s/u.test(text[at - 1]!) ? "" : " ";
  line.change(insert(line.state, fromText(`${gap}@`)));
}

/** A turn that failed or met a limit goes on with a model that still can. */
const canGoOn = ({ handle }: Desk) =>
  handle.get().canRetryTurn || handle.get().resumable === "turn";
function goOnWith({ app, handle }: Desk): void {
  const goOn = async ({ selection }: ModelChoice) => {
    const set = await handle.setModel(selection);
    if (!set.ok) return set;
    return handle.get().resumable === "turn" ? handle.resume() : handle.retryTurn();
  };
  app.open({
    kind: "pick",
    title: "Go on with another model",
    placeholder: "Type to filter",
    long: true,
    enter: "go on",
    empty: "No other model can run now.",
    rows: (query) =>
      matching(
        handle.models
          .get()
          .filter(
            ({ selection, unavailable }) =>
              unavailable === null && !sameModel(selection, handle.get().settings.model),
          ),
        query,
        (choice) => [fullName(choice), choice.providerLabel],
      ).map((choice) => ({
        key: `${choice.selection.instanceId}:${choice.selection.model}`,
        title: fullName(choice),
        run: () =>
          void app.act(() => goOn(choice), { say: `It goes on with ${fullName(choice)}.` }),
      })),
  });
}

export const boxActions = needing(
  {
    "box.pasteToFile": "orchestration:operate",
    "thread.compact": "orchestration:operate",
    "thread.otherModel": "orchestration:operate",
  },
  [
    {
      id: "box.format",
      name: "Format the text",
      terms: ["bold", "italic", "code", "list", "quote", "heading", "markdown"],
      where: ["conversation"],
      when: isWriting,
      run: (app) => {
        const desk = deskOf(app);
        if (desk) chooseFormat(desk);
      },
    },
    {
      id: "box.mention",
      name: "Mention a file, thread or model",
      terms: ["reference", "@", "folder", "project"],
      where: ["conversation"],
      when: (app) => deskOf(app)?.box.mode() === null,
      run: (app) => {
        const desk = deskOf(app);
        if (desk) mention(app, desk);
      },
    },
    {
      id: "box.pasteToFile",
      name: "Attach the pasted text as a file",
      terms: ["paste", "long", "excerpt", "upload"],
      where: ["conversation"],
      when: (app) => {
        const box = deskOf(app)?.box;
        return box?.mode() === null && lastPaste(box.line().document) !== null;
      },
      run: (app) => {
        const desk = deskOf(app);
        if (desk) void pasteToFile(desk);
      },
    },
    {
      id: "thread.compact",
      name: "Compact the conversation",
      terms: ["context", "shorten", "summarize", "tokens"],
      where: ["conversation"],
      on: "thread",
      when: (app) => {
        const desk = deskOf(app);
        if (!desk || desk.handle.get().entries.length === 0) return false;
        if (desk.handle.get().parent?.readOnly || desk.handle.get().handOff?.state === "moved")
          return false;
        if (desk.box.files().length > 0) return "Send or remove the files in the box first.";
        return desk.knows("/compact") === false ? "This agent cannot do that." : true;
      },
      run: (app) => {
        const desk = deskOf(app);
        if (!desk) return;
        desk.reader.toEnd();
        const { running } = desk.handle.get();
        void app.act(() => desk.handle.send("/compact", running ? "queue" : "send"));
      },
    },
    {
      id: "thread.otherModel",
      name: "Go on with another model",
      terms: ["retry", "limit", "failed", "recover", "switch"],
      where: ["conversation"],
      on: "thread",
      when: (app) => {
        const desk = deskOf(app);
        return desk !== null && canGoOn(desk);
      },
      run: (app) => {
        const desk = deskOf(app);
        if (desk) goOnWith(desk);
      },
    },
  ],
);
