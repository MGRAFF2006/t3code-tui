/** Drafts put aside: Ctrl+S does it while nothing runs, and brings them back into an empty box. */
import type { Stashed } from "../../client/areas/stash/types.ts";
import { age, count } from "../format.ts";
import { matching } from "../matching.ts";
import type { Action, App } from "../types.ts";
import { readable } from "./contexts.ts";
import type { Conversation, Desk } from "./types.ts";

const deskOf = (app: App): Desk | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation).desk : null;
};

const firstLine = ({ text, attachments }: Stashed) =>
  readable(text).trim().split("\n")[0] || attachments.map(({ name }) => name).join(", ");

const takeOut = ({ app, handle, go }: Desk, { id }: Stashed) => {
  go("write");
  void app.act(() => app.client.unstash(id, handle.draft));
};

function choose(desk: Desk): void {
  const { app } = desk;
  app.open({
    kind: "pick",
    title: "Put aside",
    placeholder: "Type to filter",
    long: true,
    enter: "take it back",
    empty: "Nothing is put aside.",
    rows: (query) =>
      matching(app.client.stash.get(), query, ({ text }) => [text]).map((entry) => ({
        key: entry.id,
        title: firstLine(entry),
        ...(entry.attachments.length > 0 && { note: count(entry.attachments.length, "file") }),
        right: age(entry.at, app.clock.now()),
        disabled: desk.box.isEmpty() ? null : "the box is not empty",
        run: () => takeOut(desk, entry),
      })),
  });
}

function drop(desk: Desk): void {
  const { app } = desk;
  app.open({
    kind: "pick",
    title: "Delete what was put aside",
    placeholder: "Type to filter",
    long: true,
    enter: "delete",
    empty: "Nothing is put aside.",
    rows: (query) =>
      matching(app.client.stash.get(), query, ({ text }) => [text]).map((entry) => ({
        key: entry.id,
        title: firstLine(entry),
        right: age(entry.at, app.clock.now()),
        keep: true,
        run: () => void app.act(() => app.client.dropStash(entry.id), { say: "Deleted." }),
      })),
  });
}

/** What Ctrl+S does with the box as it is, or null. */
function next(app: App): { readonly name: string; readonly words: string; run: () => void } | null {
  const desk = deskOf(app);
  if (!desk || desk.box.mode() !== null) return null;
  const { box, handle, ref } = desk;
  const all = app.client.stash.get();
  if (!box.isEmpty())
    return {
      name: "Put the draft aside",
      words: "put aside",
      run: () =>
        void app.act(() => app.client.stashDraft(handle.draft, ref.environmentId), {
          say: "Put aside. ^S in an empty box brings it back.",
        }),
    };
  const [only] = all;
  if (!only) return null;
  return {
    name: "Take back what was put aside",
    words: "take back",
    run: () => (all.length === 1 ? takeOut(desk, only) : choose(desk)),
  };
}

export const stashActions: ReadonlyArray<Action> = [
  {
    id: "box.stash",
    name: (app) => next(app)?.name ?? "",
    terms: ["stash", "later", "draft", "save", "restore"],
    keys: ["ctrl+s"],
    where: ["conversation"],
    hint: (app) => next(app)?.words ?? "",
    help: "put the draft aside, or take it back",
    when: (app) => next(app) !== null,
    run: (app) => next(app)?.run(),
  },
  {
    id: "box.stashDrop",
    name: "Delete what was put aside",
    terms: ["stash", "draft", "remove"],
    where: ["conversation"],
    when: (app) => deskOf(app) !== null && app.client.stash.get().length > 0,
    run: (app) => {
      const desk = deskOf(app);
      if (desk) drop(desk);
    },
  },
];
