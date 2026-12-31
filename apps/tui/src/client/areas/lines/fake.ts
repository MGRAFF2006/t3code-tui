import type { Draft } from "../../types.ts";
import { createSignal, keep } from "../../signal.ts";
import type { HalfLine, LineArea } from "./types.ts";

/** `make`: a box in memory that calls back when it gets or loses its text. */
export function fakeLines(make: () => Draft): LineArea {
  const boxes = new Map<string, Draft>();
  const changes = createSignal(0);
  return {
    lineDraft: (environmentId, name) => {
      const key = `${environmentId}:${name}`;
      let box = boxes.get(key);
      if (box === undefined) {
        box = make();
        boxes.set(key, box);
        box.subscribe(() => changes.set(changes.get() + 1));
      }
      return box;
    },
    takeLines: (environmentId, name) => {
      const box = boxes.get(`${environmentId}:${name}`);
      const text = box?.get() ?? "";
      box?.set("");
      return text === "" ? [] : [text];
    },
    lineDrafts: (environmentId, start) => {
      const before = `${environmentId}:`;
      let lines: ReadonlyArray<HalfLine> = [];
      return {
        get: () =>
          (lines = keep(
            lines,
            Array.from(boxes, ([key, box]) => ({ key, text: box.get() }))
              .filter(({ key, text }) => text !== "" && key.startsWith(before + start))
              .map(({ key, text }) => ({ name: key.slice(before.length), text }))
              .toSorted((one, other) => (one.name < other.name ? -1 : 1)),
          )),
        subscribe: changes.subscribe,
      };
    },
  };
}
