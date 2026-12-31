/** Finding in the thread: the box becomes the line for the words, and gives everything back afterwards. */
import { createLine } from "../../ui/blocks/line.ts";
import { keepChange } from "./box-keys.ts";
import { leaveFileAnswer } from "./kept.ts";
import { openHit } from "./hit.ts";
import { sameFiles } from "./queued-edit.ts";
import type { ConversationOptions, Desk, Where } from "./types.ts";

export interface Finding {
  readonly start: () => void;
  /** Back to where somebody was before. False when nothing is being looked for. */
  readonly leave: () => boolean;
  /** Ends whatever else the box is used for. */
  readonly leaveMode: (to: Where) => void;
  readonly close: () => void;
}

export function createFinding(
  desk: Desk,
  hit: ConversationOptions["find"],
  /** Somebody has pressed a key here since the thread was opened. */
  wentOn: () => boolean,
): Finding {
  const { app, box, find, go, handle, reader, requests } = desk;
  let backTo: { readonly where: Where; readonly scroll: () => void } | null = null;
  const startFind = (text = "", at: string | null = null) => {
    backTo = { where: desk.where(), scroll: reader.keep() };
    const from = at ?? reader.marked()?.key ?? null;
    box.enter({ kind: "find", key: "find" }, createLine({ text }));
    find.start(from);
    go("write");
    find.set(text);
  };
  const leaveMode = (to: Where) => {
    find.stop();
    const mode = box.mode();
    const isEdit = mode?.kind === "queued" || mode?.kind === "from";
    const text = box.text();
    const line = box.line();
    const isLost =
      isEdit &&
      !box.isUnchanged() &&
      (text !== mode.text || !sameFiles(box.files(), mode.files?.own ?? []));
    if (isLost && mode.kind === "queued") desk.handle.leaveEdit(mode.key);
    if (mode?.kind === "answer") leaveFileAnswer(box);
    else box.leave();
    go(to);
    if (isLost) keepChange(desk, mode, text, line);
  };
  const stopHit = hit
    ? openHit(handle, hit, {
        show: (key, words) => {
          if (wentOn()) return app.say(`“${words}” is loaded now. ^F finds it.`);
          if (key !== null) reader.show(key);
          startFind(words, key);
        },
        fail: app.fail,
      })
    : () => {};

  return {
    start: () => startFind(),
    leave: () => {
      if (box.mode()?.kind !== "find" || backTo === null) return false;
      const { where, scroll } = backTo;
      leaveMode(where === "request" && requests.current() === null ? "read" : where);
      scroll();
      return true;
    },
    leaveMode,
    close: stopHit,
  };
}
