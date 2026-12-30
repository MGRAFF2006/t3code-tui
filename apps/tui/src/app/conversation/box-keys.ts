/** Keys of the box that mean more than text, and a change of a message that Esc left. */
import type { KeyEvent } from "../../term/types.ts";
import { fromText } from "../../ui/editor/document.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import type { Mode } from "./box.ts";
import { beginsAnew, toggleFresh } from "./fresh.ts";
import { suggested } from "./status.ts";
import type { Conversation, Desk } from "./types.ts";

/** Up goes through what waits and what was sent, → takes the suggested message. False for everything else. */
export function boxKey(desk: Desk, event: KeyEvent): boolean {
  const { box, find, handle } = desk;
  if (box.mode()?.kind === "find" && (event.key === "up" || event.key === "down")) {
    find.go(event.key === "up" ? "older" : "newer");
    return true;
  }
  if (event.key === "backspace" && box.mode() === null && box.isEmpty() && beginsAnew(desk)) {
    toggleFresh(desk);
    return true;
  }
  const next = suggested(desk);
  if (next !== null && !event.ctrl && !event.alt) {
    if (event.key === "right") {
      box.put(fromText(next));
      return true;
    }
    if (event.key === "backspace") {
      handle.dismissSuggestedPrompt();
      return true;
    }
  }
  if (event.key === "up" && !event.shift && !event.ctrl) {
    const mode = box.mode();
    const waiting = handle.get().entries.filter((entry) => entry.kind === "queued");
    // Up goes through what still waits first, then through what was sent.
    if (mode === null && box.isEmpty() && waiting.length > 0) {
      desk.edit.start(waiting.at(-1)!, "write");
      return true;
    }
    if (mode?.kind === "queued" && mode.back === "write" && box.isUnchanged()) {
      const older = waiting[waiting.findIndex(({ key }) => key === mode.key) - 1];
      box.leave();
      if (older) {
        desk.edit.start(older, "write");
        return true;
      }
    }
  }
  if (event.key === "up" && box.mode() === null)
    box.offerSent(
      handle
        .get()
        .entries.flatMap((entry) =>
          (entry.kind === "message" && entry.from === "you") || entry.kind === "unconfirmed"
            ? [entry.text]
            : [],
        ),
    );
  return false;
}

/** The change is not saved, but ^Z takes it up again. */
export function keepChange(desk: Desk, mode: Mode, text: string, line: LineState): void {
  const { app } = desk;
  app.undo.push(async () => {
    // The page may have been closed and opened again.
    const { box, go, edit } = (app.page() as Partial<Conversation>).desk ?? desk;
    if (box.mode() !== null) return { ok: false, message: "Finish what is in the box first." };
    let words = "Here is your change again. It is not saved yet.";
    if (mode.kind === "queued") words = edit.resume(mode.key, mode.back ?? "read", line);
    else {
      box.enter({ ...mode, text });
      go("write");
    }
    // After the general words for an undo.
    app.clock.later(0, () => app.say(words));
    return { ok: true };
  });
  app.say("Your change was not saved. ^Z takes it up again.");
}
