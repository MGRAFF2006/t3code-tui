import { expect, it } from "vite-plus/test";
import type { ScheduledTaskSchedule } from "@t3tools/contracts/scheduledTask";
import { scheduleWords } from "../../client/areas/schedule/words.ts";
import { readSchedule } from "./when.ts";

process.env.TZ = "Europe/Berlin";
const NOW = Date.parse("2026-12-29T20:00:00Z");

it.each([
  ["daily 6:30", "Every day at 06:30"],
  ["weekdays 9", "Weekdays at 09:00"],
  ["Thu, Mon at 18:00", "Mon, Thu at 18:00"],
  ["every friday 18:00", "Fri at 18:00"],
  ["every 90 minutes", "Every 1 hour 30 minutes"],
  ["every hour", "Every hour"],
  ["tomorrow 9:00", "Once, 2026-12-30 09:00"],
  ["once friday 9", "Once, 2027-01-01 09:00"],
  ["webhook", "On webhook"],
])("reads %s, and its own words again", (typed, words) => {
  for (const text of [typed, words]) {
    const read = readSchedule(text, NOW);
    expect(read.ok && scheduleWords(read.schedule as ScheduledTaskSchedule)).toBe(words);
  }
});

it.each(["", "soon", "daily", "daily 25:00", "every 10 seconds", "every 0 minutes", "monday"])(
  "refuses %j",
  (typed) => expect(readSchedule(typed, NOW).ok).toBe(false),
);
