/** Keys of the box that mean more than text, and a change of a message that Esc left. */
import type { KeyEvent } from "../../term/types.ts";
import { fromText } from "../../ui/editor/document.ts";
import type { Mode } from "./box.ts";
import { editQueued } from "./marked.ts";
import { isFresh, toggleFresh } from "./fresh.ts";
import { suggested } from "./status.ts";
import type { Desk } from "./types.ts";

/** Up goes through what waits and what was sent, → takes the suggested message. False for everything else. */
export function boxKey(desk: Desk, event: KeyEvent): boolean {
  const { box, find, handle } = desk;
  if (box.mode()?.kind === "find" && (event.key === "up" || event.key === "down")) {
    find.go(event.key === "up" ? "older" : "newer");
    return true;
  }
  if (event.key === "backspace" && box.mode() === null && box.isEmpty() && isFresh(desk)) {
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
      editQueued(desk, waiting.at(-1)!, "write");
      return true;
    }
    if (mode?.kind === "queued" && mode.back === "write" && box.isUnchanged()) {
      const older = waiting[waiting.findIndex(({ key }) => key === mode.key) - 1];
      box.leave();
      if (older) {
        editQueued(desk, older, "write");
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
export function keepChange(desk: Desk, mode: Mode, text: string): void {
  const { app, box, go, handle } = desk;
  app.undo.push(async () => {
    if (box.mode() !== null) return { ok: false, message: "Finish what is in the box first." };
    if (mode.kind === "queued") {
      const entry = handle.get().entries.find(({ key }) => key === mode.key);
      if (entry?.kind !== "queued")
        return { ok: false, message: "This message is on its way already." };
      editQueued(desk, { ...entry, text }, mode.back ?? "read");
    } else {
      box.enter({ ...mode, text });
      go("write");
    }
    // After the general words for an undo.
    app.clock.later(0, () => app.say("Here is your change again. It is not saved yet."));
    return { ok: true };
  });
  app.say("Your change was not saved. ^Z takes it up again.");
}
