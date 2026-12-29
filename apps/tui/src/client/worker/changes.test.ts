import { expect, it } from "@effect/vitest";
import type { Entry } from "../types.ts";
import { applyChange, createSending } from "./changes.ts";

const message = (key: string, text: string, revision = 1) =>
  ({ kind: "message", key, text, revision, attachments: [] }) as unknown as Entry;

/** Sends each state as the worker does and returns what the interface has after each. */
function cross(states: ReadonlyArray<object>) {
  const changeOf = createSending();
  let held: object = { entries: [] };
  return states.map((state) => {
    const change = structuredClone(changeOf(state));
    held = applyChange(held, change);
    return { change, held: held as { readonly entries: ReadonlyArray<Entry> } };
  });
}

it("arrives as the same state after every kind of change, and keeps what did not change", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((key) => message(key, key)) as [
    Entry,
    Entry,
    Entry,
    Entry,
  ];
  const states = [
    { title: "one", entries: [a, b, c] },
    { title: "one", entries: [d, a, b, c] },
    { title: "two", entries: [d, a, message("b", "other", 2), c] },
    { title: "two", entries: [c, d] },
    { title: "two", entries: [] },
    { title: "two", entries: [a, b] },
  ];
  const seen = cross(states);
  seen.forEach(({ held }, index) => expect(held).toEqual(states[index]));
  expect(seen[1]!.held.entries[1]).toBe(seen[0]!.held.entries[0]);
  // A row that only moved is still the same object.
  expect(seen[3]!.held.entries[1]).toBe(seen[2]!.held.entries[0]);
});

it("sends only the new part of a text that grows", () => {
  const long = "x".repeat(10_000);
  const still = message("a", "a");
  const [, grown, replaced] = cross([
    { entries: [still, message("b", long)] },
    { entries: [still, message("b", `${long} end`, 2)] },
    { entries: [still, message("b", "new", 3)] },
  ]);
  expect(grown!.change.lists.entries).toMatchObject({
    rows: [],
    changed: [],
    grown: [[1, 2, " end"]],
  });
  expect(grown!.held.entries[1]).toEqual(message("b", `${long} end`, 2));
  expect(replaced!.held.entries[1]).toEqual(message("b", "new", 3));
});
