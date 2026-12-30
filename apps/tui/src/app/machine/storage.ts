/** What T3 Code keeps on the disks of a machine, and what it cleaned up. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Storage, StorageState } from "../../client/areas/storage/types.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { shortenPath } from "../../ui/blocks/sheet.ts";
import type { Line, Span } from "../../ui/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { block, row } from "../conversation/rows.ts";
import { sizeOf } from "../files/kinds.ts";
import { age, count } from "../format.ts";
import type { Piece } from "../reader.ts";
import type { App } from "../types.ts";
import { createMachinePage, type MachinePage } from "./page.ts";

export type About = "text";
export type StoragePage = MachinePage<Storage, About>;

const LOW = 0.1;
type Cleanup = NonNullable<StorageState["lastCleanup"]>;
const RESULT: Readonly<Record<Cleanup["entries"][number]["result"], Span | null>> = {
  removed: icon("done"),
  kept: null,
  failed: icon("failed"),
};

const part = (
  key: string,
  lines: (width: number) => ReadonlyArray<Line>,
  more: Partial<Part> = {},
): Piece<About> => ({ about: "text", part: { block: block(key, lines), ...more } });
const heading = (words: string) =>
  part(`heading:${words}`, () => [row(null, [bold(words)])], { markable: false });

function cleanupPieces(cleanup: Cleanup, now: number): ReadonlyArray<Piece<About>> {
  const { at, removed, kept, failed, freed, entries, more } = cleanup;
  const since = age(at, now);
  const words = [
    `${removed} removed`,
    `${kept} kept`,
    ...(failed > 0 ? [`${failed} failed`] : []),
    `${sizeOf(freed)} came free`,
  ];
  return [
    heading("Last cleanup"),
    part(
      "cleanup",
      (width) =>
        paragraph(
          removed + kept + failed === 0 ? "There was nothing to clean up." : words.join(", "),
          width,
          {
            right: [quiet(since === "now" ? "just now" : `${since} ago`)],
          },
        ),
      { tight: true, stop: true },
    ),
    ...entries.map(({ what, result, why }, index) =>
      part(
        `entry:${index}`,
        (width) => [
          row(RESULT[result], [{ text: shortenPath(what, Math.max(8, width - 5)) }]),
          ...(why === null ? [] : paragraph(why, width, { style: QUIET })),
        ],
        { tight: index > 0 },
      ),
    ),
    ...(more > 0
      ? [part("more", () => [row(null, [quiet(`${more} more, which T3 Code does not name`)])])]
      : []),
  ];
}

export function storagePieces(
  state: StorageState,
  { now }: { readonly now: number },
): ReadonlyArray<Piece<About>> {
  const { loading, problem, disks, database, lastCleanup, cannotCleanUp } = state;
  if (loading) return [part("loading", (width) => paragraph("Loading", width, { style: QUIET }))];
  return [
    ...(problem === null
      ? []
      : [part("problem", (width) => paragraph(problem, width, { symbol: icon("failed") }))]),
    ...(disks.length === 0 ? [] : [heading("Disks")]),
    ...disks.map(({ name, free, total, holdsT3 }, index) =>
      part(
        `disk:${index}`,
        () => {
          const isLow = free < total * LOW;
          const words = `${sizeOf(free)} free`;
          return [
            row(
              isLow ? icon("limited") : null,
              [{ text: name }, ...(holdsT3 ? [quiet("  T3 Code is here")] : [])],
              [isLow ? inked(words, "woke") : { text: words }, quiet(` of ${sizeOf(total)}`)],
            ),
          ];
        },
        { tight: true, stop: index === 0 },
      ),
    ),
    ...(database === null
      ? []
      : [
          heading("What T3 Code uses"),
          part(
            "database",
            (width) => [
              row(null, [{ text: "Database" }], [{ text: sizeOf(database.bytes) }]),
              ...(database.reclaimable > 0
                ? paragraph(`${sizeOf(database.reclaimable)} of it is empty.`, width, {
                    style: QUIET,
                  })
                : []),
              ...(database.why === null ? [] : paragraph(database.why, width, { style: QUIET })),
            ],
            { tight: true, stop: true },
          ),
        ]),
    ...(lastCleanup === null
      ? [
          heading("Last cleanup"),
          part(
            "cleanup",
            (width) =>
              paragraph(cannotCleanUp ?? "Nothing was cleaned up yet.", width, { style: QUIET }),
            { tight: true },
          ),
        ]
      : cleanupPieces(lastCleanup, now)),
  ];
}

export const createStoragePage = (app: App, environmentId: EnvironmentId): StoragePage =>
  createMachinePage<StorageState, Storage, About>(app, environmentId, {
    place: "storage",
    title: "Storage",
    open: (id) => app.client.storage(id),
    pieces: storagePieces,
    enter: () => {},
    enterWords: () => null,
    kinds: () => ["storage"],
    hints: ["app.menu"],
    right: () => [],
  });

export function cleanUp(app: App, page: StoragePage): void {
  const name = page.host()?.label ?? "this machine";
  app.open({
    kind: "choose",
    title: `Clean up ${name} now?`,
    text: "Deletes what the rules in its settings allow: worktrees, captures of the browser and logs that are old enough. It cannot be brought back. Branches and threads stay. T3 Code only says afterwards how much came free.",
    answers: [
      {
        key: "y",
        label: "Clean up",
        run: () =>
          void app
            .act(() => page.live().cleanUp(), { busy: `Cleaning up ${name}` })
            .then((ok) => {
              const last = page.live().get().lastCleanup;
              if (ok && last)
                app.say(
                  `${count(last.removed, "thing")} removed, ${sizeOf(last.freed)} came free.`,
                );
            }),
      },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}

export function reclaim(app: App, page: StoragePage): void {
  const database = page.live().get().database;
  if (!database) return;
  const name = page.host()?.label ?? "this machine";
  app.open({
    kind: "choose",
    title: `Make the database of ${name} smaller?`,
    text: `Gives about ${sizeOf(database.reclaimable)} back to the disk. T3 Code restarts there for it: ${name} is away for about ${count(Math.max(1, Math.ceil(database.minutes)), "minute")}, and agents that work are stopped. No thread is lost.`,
    answers: [
      {
        key: "y",
        label: "Restart and make it smaller",
        run: () =>
          void app.act(() => page.live().reclaim(), {
            say: `${name} works on it and comes back by itself.`,
            busy: `Asking ${name}`,
          }),
      },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}
