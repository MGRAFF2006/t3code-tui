/** Writes the text of the box in the person's own editor and takes it back, also when this client did not live to see it. */
import { editorName, editText } from "../files/editor.ts";
import { type Opened, takeTexts } from "../files/unsaved.ts";
import type { Desk } from "./types.ts";

const nameOf = ({ ref }: Pick<Desk, "ref">) => `message:${ref.environmentId}:${ref.threadId}`;

function openedFor(desk: Desk, base: string): Opened {
  const { app, ref } = desk;
  const name = nameOf(desk);
  return {
    name,
    // One for each time, so that two windows never write over each other.
    id: `${app.clock.now()}`,
    base,
    file: {
      name,
      ref,
      folder: "",
      path: desk.row()?.title ?? desk.handle.get().title,
      at: app.clock.now(),
      isNew: false,
      isMessage: true,
    },
  };
}

export function editOutside(desk: Desk): void {
  const { app, box } = desk;
  const convert = box.rich();
  if (convert === null) return;
  const text = convert.toFile(box.line().document);
  let isRescued = false;
  const file = { name: "message.md", text, line: 1, opened: openedFor(desk, text) };
  const put = (left: string) => box.change(convert.fromFile(box.line(), left));
  void editText(app, file, (left) => {
    isRescued = true;
    put(left);
  }).then((written) => {
    if (written !== null) put(written);
    else
      app.fail(
        isRescued
          ? `${editorName()} was ended. What it had written is in the box, not sent.`
          : `${editorName()} did not end well. The text is as it was.`,
      );
  });
}

/** What an editor had of this thread when its client was ended. True when it stands in the box now. */
export async function takeBack(desk: Desk): Promise<boolean> {
  const { app, box, handle, ref } = desk;
  if (!app.kept.has(nameOf(desk))) return false;
  const { fromFile, toFile } = await import("../../ui/editor/convert.ts");
  const [last, ...others] = takeTexts(app.kept, nameOf(desk)).toReversed();
  if (last === undefined) return false;
  let hasAside = false;
  const putAside = async () => {
    const put = await app.client.stashDraft(handle.draft, ref.environmentId);
    if (put.ok) hasAside = true;
    return put.ok;
  };
  // More than one only when several windows were ended. The newest stays in the box.
  if (box.mode() === null)
    for (const { text } of others) {
      if (!box.isEmpty() && toFile(box.line().document) !== last.base) await putAside();
      if (box.isEmpty()) {
        box.change(fromFile(box.line(), text));
        await putAside();
      }
    }
  const isSame = toFile(box.line().document) === last.base;
  // Something else was begun there since.
  if (!isSame && !box.isEmpty() && (box.mode() !== null || !(await putAside()))) {
    app.copy(last.text, "What you wrote in your editor");
    return false;
  }
  box.change(fromFile(box.line(), last.text));
  if (hasAside)
    app.fail(
      "Your text from the editor is back in the box. The draft is put aside, ^S brings it back.",
    );
  else app.say("Your text from the editor is back, not sent.");
  return true;
}
