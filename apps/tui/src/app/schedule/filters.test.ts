import { ScheduledTaskUpsertSchedule } from "@t3tools/contracts/scheduledTask";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { filterWords, problemWithKey, readAge, readFilter } from "./filters.ts";

const isSchedule = Schema.is(ScheduledTaskUpsertSchedule);

it.each([
  ["body.action = opened", { path: "body.action", op: "equals", value: "opened" }],
  ["headers.x-event != ping", { path: "headers.x-event", op: "notEquals", value: "ping" }],
  [
    "body.ref starts with refs/heads/",
    { path: "body.ref", op: "startsWith", value: "refs/heads/" },
  ],
  [
    "body.action in opened, reopened",
    { path: "body.action", op: "in", value: ["opened", "reopened"] },
  ],
  ["body.pull_request exists", { path: "body.pull_request", op: "exists" }],
  [
    "body.labels.[].name = in review",
    { path: "body.labels.[].name", op: "equals", value: "in review" },
  ],
] as const)("reads %s, writes it the same and T3 takes it", (text, filter) => {
  expect(readFilter(text)).toEqual({ ok: true, filter });
  expect(filterWords(filter as never)).toBe(text);
  expect(isSchedule({ type: "webhook", signature: null, filters: [filter] })).toBe(true);
});

it.each([
  "",
  "opened",
  "action = opened",
  "body. = x",
  "body.action =",
  "body.action in ,",
  "body..a exists",
])("says what is missing in “%s”", (text) => expect(readFilter(text).ok).toBe(false));

it.each([
  "{{headers.x-github-delivery}}",
  "a-{{body.id}}-{{query.n}}",
  "{{request}}",
  "",
  "delivery",
  "{{delivery}}",
  "{{body.id}} {{",
  "{{body..id}}",
])("agrees with T3 about the key “%s”", (replayKey) => {
  expect(problemWithKey(replayKey) === null).toBe(
    isSchedule({ type: "webhook", signature: null, dedupe: { replayKey } }),
  );
});

it("reads an age in minutes and hours, as far as T3 takes it", () => {
  expect(["30", "2h", "24 hours", "1 min", ""].map(readAge)).toEqual([30, 120, 1440, 1, null]);
  for (const wrong of ["0", "25h", "soon", "1.5"]) expect(typeof readAge(wrong)).toBe("string");
});
