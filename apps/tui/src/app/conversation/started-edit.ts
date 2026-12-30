/** Somebody changes a queued message, and it leaves the queue meanwhile. What they wrote must not go with it. */
import type { Desk } from "./types.ts";

/** After every change of the thread. */
export function followEdit(desk: Desk): void {
  const { app, box, handle, ref } = desk;
  const mode = box.mode();
  if (mode?.kind !== "queued") return;
  const { entries, loading } = handle.get();
  if (loading || entries.some(({ kind, key }) => kind === "queued" && key === mode.key)) return;
  const what = entries.some(({ runId }) => runId === mode.key)
    ? "That message already started."
    : "That message was removed.";
  const text = box.text().trim();
  const isSame = box.isUnchanged() || text === "";
  box.leave();
  if (isSame) {
    desk.go(mode.back ?? "read");
    app.say(what);
    return;
  }
  desk.go("write");
  if (box.isEmpty()) {
    box.replace(text);
    app.say(`${what} Your edit is back in the box.`);
    return;
  }
  // Something else was begun there, so it is put aside like any other text.
  const aside = handle.queuedBox(mode.key);
  aside.set(text);
  void app.client.stashDraft(aside, ref.environmentId).then((put) => {
    if (put.ok) app.say(`${what} Your edit is put aside. ^S in an empty box brings it back.`);
    else app.fail(put.message);
  });
}
