/** Words on threads, given by people or agents, and which of them hide a thread. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { SYMBOLS } from "../../ui/icons.ts";
import { withMachine } from "../projects/add.ts";
import { needing } from "../rights.ts";
import type { Action, App, PickRow } from "../types.ts";
import { createTicks } from "./ticks.ts";

const tick = (on: boolean) => [{ text: on ? `${SYMBOLS.done} ` : "  ", style: { bold: true } }];
const clean = (text: string) => text.trim().replace(/^#/u, "");

function openTags(app: App): void {
  const start = app.target();
  if (!start) return;
  const { ref, title } = start;
  const ticks = createTicks(
    () => app.rowOf(ref)?.tags ?? [],
    async (all) => {
      const done = await app.act(() => app.client.setTags(ref, all));
      app.redraw();
      return done;
    },
  );
  const known = () =>
    [
      ...new Set(
        app
          .overview()
          .threads.filter((row) => row.ref.environmentId === ref.environmentId)
          .flatMap(({ tags }) => tags)
          .concat(ticks.now()),
      ),
    ].toSorted();
  app.open({
    kind: "pick",
    title: `Tags of ${title}`,
    placeholder: "A tag, or a new one",
    enter: "put on or take off",
    empty: "Write a word to make the first tag.",
    rows: (query): ReadonlyArray<PickRow> => {
      const typed = clean(query);
      const all = known();
      const own = ticks.now();
      return [
        ...all
          .filter((tag) => tag.toLowerCase().includes(typed.toLowerCase()))
          .map((tag) => {
            const on = own.includes(tag);
            return {
              key: tag,
              before: tick(on),
              title: tag,
              bold: on,
              keep: true,
              run: () => ticks.turn(tag, !on),
            };
          }),
        ...(typed === "" || all.includes(typed)
          ? []
          : [
              {
                key: "new",
                before: tick(false),
                title: `New tag ${typed}`,
                keep: true,
                run: () => ticks.turn(typed, true),
              },
            ]),
      ];
    },
  });
}

function openFilter(app: App, environmentId: EnvironmentId, label: string): void {
  const filter = app.client.tagFilter(environmentId);
  const stop = filter.subscribe(() => app.redraw("data"));
  const change = (next: Parameters<App["client"]["setTagFilter"]>[1]) =>
    app.act(() => app.client.setTagFilter(environmentId, next));
  // Whoever picks a tag wants it hidden now, not only once something else is switched on.
  const ticks = createTicks(
    () => filter.get().hidden,
    (hidden, isPicked) => change({ hidden, ...(isPicked && { on: true }) }),
  );
  app.open({
    kind: "pick",
    title: `Hide threads by tag on ${label}`,
    placeholder: "Type to filter",
    enter: "change",
    rows: (query): ReadonlyArray<PickRow> => {
      const { on, known } = filter.get();
      const hidden = ticks.now();
      const typed = clean(query).toLowerCase();
      return [
        {
          key: "on",
          title: on ? "Threads with these tags are hidden" : "No thread is hidden",
          note: "in every app of this machine",
          keep: true,
          run: () => void change({ on: !on }),
        },
        ...known
          .filter((tag) => tag.toLowerCase().includes(typed))
          .map((tag) => {
            const isHidden = hidden.includes(tag);
            return {
              key: `tag:${tag}`,
              before: tick(isHidden),
              title: tag,
              bold: isHidden && on,
              keep: true,
              run: () => ticks.turn(tag, !isHidden),
            };
          }),
      ];
    },
    closed: stop,
  });
}

export const tagActions: ReadonlyArray<Action> = needing(
  {
    "thread.tags": "orchestration:operate",
  },
  [
    {
      id: "thread.tags",
      name: "Tags",
      terms: ["label", "organize"],
      on: "thread",
      when: (app) => app.target() !== null,
      run: openTags,
    },
    {
      id: "list.hideTags",
      name: "Hide threads by tag",
      terms: ["filter", "tags"],
      when: (app) => app.overview().hosts.some(({ phase }) => phase === "connected"),
      run: (app) =>
        withMachine(app, "Hide threads by tag on which machine?", ({ environmentId, label }) =>
          openFilter(app, environmentId, label),
        ),
    },
  ],
);
