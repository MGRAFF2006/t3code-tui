// oxlint-disable effecttsgo/global-date -- times are read as this terminal counts them
import { expect, it } from "vite-plus/test";
import { readWhen } from "./when.ts";

const at = (text: string) => new Date(text).getTime();
const read = (typed: string, now: string) => {
  const when = readWhen(typed, at(now));
  return when.ok ? when.at : when.message;
};

it("keeps the time of day over a change of the clocks, and takes tomorrow for an hour that is over", () => {
  expect(read("1 day", "2027-03-27T20:00")).toBe(at("2027-03-28T20:00"));
  expect(read("9:00", "2026-12-30T14:30")).toBe(at("2026-12-31T09:00"));
  expect(read("wednesday 8", "2026-12-30T14:30")).toBe(at("2027-01-06T08:00"));
});

it("refuses days that do not exist and times that are over", () => {
  expect(read("2027-02-30", "2026-12-30T14:30")).toBe("There is no such day in the calendar.");
  expect(read("today 9", "2026-12-30T14:30")).toBe("That time is over already.");
});
