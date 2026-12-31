/** Drafts put aside: Ctrl+S does it while nothing runs, and brings them back into an empty box. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Stashed } from "../../client/areas/stash/types.ts";
import type { Draft } from "../../client/types.ts";
import { age, count } from "../format.ts";
import { matching } from "../matching.ts";
import type { Action, App } from "../types.ts";
import { nameOfMessage } from "./contexts.ts";
import { deskOf } from "./types.ts";

export const OTHER_DRAFT =
  "Another window left a draft here too. It is put aside, ^S in an empty box brings it back.";

/** A box what was put aside can go into. */
export interface StashBox {
  readonly draft: Draft;
  readonly environmentId: EnvironmentId;
  readonly isEmpty: () => boolean;
  /** What came back stands in the draft now. */
  readonly show: () => void;
}
/** That of an open thread, or of the page for a new one. */
function boxOf(app: App): StashBox | null {
  const desk = deskOf(app);
  if (!desk)
    return (app.page() as { readonly stashBox?: () => StashBox | null }).stashBox?.() ?? null;
  const { box, handle, ref, go } = desk;
  return box.mode() !== null
    ? null
    : {
        draft: handle.draft,
        environmentId: ref.environmentId,
        isEmpty: box.isEmpty,
        show: () => go("write"),
      };
}

const firstLine = ({ text, attachments }: Stashed) =>
  nameOfMessage(text) || attachments.map(({ name }) => name).join(", ");

const takeOut = (app: App, { draft, show }: StashBox, { id }: Stashed) =>
  void app.act(() => app.client.unstash(id, draft)).then((done) => done && show());

function choose(app: App, box: StashBox): void {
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
        disabled: box.isEmpty() ? null : "the box is not empty",
        run: () => takeOut(app, box, entry),
      })),
  });
}

function drop(app: App): void {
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
  const box = boxOf(app);
  if (!box) return null;
  const all = app.client.stash.get();
  if (!box.isEmpty())
    // On the page for a new thread this key starts it.
    return deskOf(app) === null
      ? null
      : {
          name: "Put the draft aside",
          words: "put aside",
          run: () =>
            void app.act(() => app.client.stashDraft(box.draft, box.environmentId), {
              say: "Put aside. ^S in an empty box brings it back.",
            }),
        };
  const [only] = all;
  if (!only) return null;
  return {
    name: "Take back what was put aside",
    words: "take back",
    run: () => (all.length === 1 ? takeOut(app, box, only) : choose(app, box)),
  };
}

export const stashActions: ReadonlyArray<Action> = [
  {
    id: "box.stash",
    name: (app) => next(app)?.name ?? "",
    terms: ["stash", "later", "draft", "save", "restore"],
    keys: ["ctrl+s"],
    where: ["conversation", "new-thread"],
    hint: (app) => next(app)?.words ?? "",
    help: "the draft aside, and back",
    when: (app) => next(app) !== null,
    run: (app) => next(app)?.run(),
  },
  {
    id: "box.stashDrop",
    name: "Delete what was put aside",
    terms: ["stash", "draft", "remove"],
    where: ["conversation", "new-thread"],
    when: (app) => boxOf(app) !== null && app.client.stash.get().length > 0,
    run: drop,
  },
];
