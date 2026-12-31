/** Settings of the thread list that belong to this terminal. */
import { COLUMNS, type ListColumn } from "../settings.ts";
import type { App } from "../types.ts";
import { one, ticks } from "./own.ts";
import type { Setting } from "./types.ts";

const GROUP = "Thread list";
const NAMES: Readonly<Record<ListColumn, string>> = {
  state: "state",
  project: "project",
  machine: "machine",
  branch: "branch",
  pull: "pull request",
  model: "model",
  age: "age",
};

/** Those that threads have now, and hidden ones whose last thread is gone. */
const tagsOf = (app: App) =>
  [
    ...new Set([
      ...app.overview().threads.flatMap(({ tags }) => tags),
      ...app.settings().hiddenTags,
    ]),
  ].toSorted((a, b) => a.localeCompare(b));

export const listSettings = (app: App): ReadonlyArray<Setting> => [
  ticks(app, "listColumns", () => COLUMNS.map((column) => [column, NAMES[column]] as const), {
    group: GROUP,
    name: "Columns",
    terms: ["rows", "metadata", "branch", "model", "layout"],
    about: "The machine shows with several of them. In a narrow window they go from the left.",
    none: "none",
  }),
  one(
    app,
    "listOrder",
    [
      ["changed", "by last change"],
      ["created", "by age", "the newest first"],
    ],
    {
      group: GROUP,
      name: "Order",
      terms: ["sort", "created", "updated", "newest"],
      about:
        "By last change Shift+↑↓ moves a thread, until it works again. Pinned ones keep their order in both.",
    },
  ),
  one(
    app,
    "listParts",
    [
      ["working", "working apart", "below the others, as in T3's own apps"],
      ["none", "none", "one list in T3's order"],
      ["project", "by project"],
    ],
    {
      group: GROUP,
      name: "Parts",
      terms: ["group", "working section", "project", "shelf"],
      about: "How open threads stand together. Snoozed and settled ones always have their own.",
    },
  ),
  ticks(app, "hiddenTags", () => tagsOf(app).map((tag) => [tag, `#${tag}`] as const), {
    group: GROUP,
    name: "Hidden tags",
    terms: ["labels", "filter", "hide"],
    about: "Such threads leave the list for a line at its end, unless they need you.",
    none: "none",
  }),
];
