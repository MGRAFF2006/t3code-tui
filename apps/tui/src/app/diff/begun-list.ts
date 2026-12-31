/** "Comments not finished": all that were begun in a thread, also those whose lines are gone. */
import type { ThreadRef } from "../../client/types.ts";
import { halfWritten } from "../half-written.ts";
import { pickHalf } from "../half-list.ts";
import type { App } from "../types.ts";
import { begunIn, readAbout } from "./begun.ts";
import type { Desk } from "./desk.ts";
import { goTo } from "./rows.ts";

const threadOf = (app: App): ThreadRef | null => app.page().thread?.() ?? null;

export function begunOf(app: App) {
  const ref = threadOf(app);
  if (ref === null) return [];
  return app.client
    .lineDrafts(ref.environmentId, begunIn(ref.threadId))
    .get()
    .flatMap((line) => {
      const about = readAbout(line.name);
      return about ? [{ ...line, about }] : [];
    });
}

/** Puts the bar on it. false: the changes that are open do not have its lines. */
export async function goToBegun(desk: Desk, name: string, goOn: () => void): Promise<boolean> {
  const begun = desk.begun.get().find(({ source }) => source === name);
  const file = desk
    .files()
    .list()
    .find(({ path }) => path === begun?.path);
  if (!begun || !file) return false;
  desk.files().setOpen(file.id, true);
  await desk.files().patch(file.id);
  const row = desk.rows().findIndex(({ file: id, item, comment }) => {
    const here = id === file.id && item !== null && comment !== null;
    return here && desk.files().comments(id).get(item)?.[comment]?.source === name;
  });
  if (row < 0) return false;
  desk.set(goTo(desk.place(), desk.rows(), desk.height(), row));
  goOn();
  return true;
}

/** `go` leads to it in the page that is open. null: that page has no lines. */
export function openBegun(app: App, go: (name: string) => Promise<boolean> | null): void {
  const ref = threadOf(app);
  if (ref === null) return;
  pickHalf(
    app,
    begunOf(app).map(({ name, text, about }) => ({
      name,
      text,
      path: about.path,
      range: about.range,
      store: halfWritten(app, ref.environmentId, name),
      put: () => {
        const { draft, close } = app.client.open(ref);
        const before = draft.get().trimEnd();
        draft.set(`${before === "" ? "" : `${before}\n\n`}${about.path}, ${about.range}: ${text}`);
        close();
        app.say("It is in the box of the thread.");
      },
    })),
    go,
  );
}
