/** "Comments not finished": all of a place, also those whose lines are gone, so that no words are out of reach. */
import { count } from "./format.ts";
import type { TextStore } from "./half-written.ts";
import { matching } from "./matching.ts";
import type { App } from "./types.ts";

export interface HalfRow {
  readonly name: string;
  readonly text: string;
  readonly path: string;
  /** `line 22` */
  readonly range: string;
  readonly store: TextStore;
  /** Puts it where it is read without its lines. */
  readonly put?: () => void;
}

/** Its lines are not here, but what somebody wrote is. */
function openLost(app: App, { text, path, range, store, put }: HalfRow): void {
  app.open({
    kind: "choose",
    title: `${path}, ${range}`,
    text: `These lines are not in what is open here. You wrote: ${text}`,
    answers: [
      ...(put
        ? [
            {
              key: "1",
              label: "Put it into your message",
              run: () => {
                put();
                store.set("");
              },
            },
          ]
        : []),
      { key: "2", label: "Copy it", run: () => app.copy(text, "Comment") },
      {
        key: "3",
        label: "Remove it",
        run: () => {
          store.set("");
          app.undo.push(async () => {
            store.set(text);
            return { ok: true };
          });
          app.say("Removed. ^Z undoes");
        },
      },
      { key: "n", label: "Leave it as it is", run: () => {} },
    ],
  });
}

/** `go` leads to it in the page that is open and says whether its lines are there. null: that page has no lines. */
export function pickHalf(
  app: App,
  all: ReadonlyArray<HalfRow>,
  go: (name: string) => Promise<boolean> | null,
): void {
  app.open({
    kind: "pick",
    title: count(all.length, "comment not finished", "comments not finished"),
    placeholder: "Type to filter",
    enter: "go on",
    rows: (query) =>
      matching(all, query.trim(), ({ text, path }) => [text, path]).map((each) => ({
        key: each.name,
        title: each.text.trim().split("\n", 1)[0] ?? "",
        right: `${each.path.split("/").at(-1)}, ${each.range}`,
        run: () => {
          const isHere = app.here();
          void Promise.resolve(go(each.name) ?? false).then((found) => {
            if (!found && isHere()) openLost(app, each);
          });
        },
      })),
  });
}
