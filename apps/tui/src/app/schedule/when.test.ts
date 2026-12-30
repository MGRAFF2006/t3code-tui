import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { ScheduledTaskSchedule } from "@t3tools/contracts/scheduledTask";
import { scheduleWords } from "../../client/areas/schedule/words.ts";
import { readSchedule } from "./when.ts";
import { moment } from "../format.ts";
import { zoneOf } from "../zone.ts";
import { whenOf } from "./words.ts";

process.env.TZ = "Europe/Berlin";
const NOW = Date.parse("2026-12-29T20:00:00Z");
const HERE = zoneOf("Europe/Berlin", NOW);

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
    const read = readSchedule(text, NOW, HERE);
    expect(read.ok && scheduleWords(read.schedule as ScheduledTaskSchedule)).toBe(words);
  }
});

it.each(["", "soon", "daily", "daily 25:00", "every 10 seconds", "every 0 minutes", "monday"])(
  "refuses %j",
  (typed) => expect(readSchedule(typed, NOW, HERE).ok).toBe(false),
);

/** The same words typed anywhere mean the clock of the machine, and are shown again as they were typed. */
describe.each(["America/New_York", "Europe/Berlin", "UTC"])("typed in %s", (here) => {
  beforeEach(() => void (process.env.TZ = here));
  afterEach(() => void (process.env.TZ = "Europe/Berlin"));
  // Summer time begins in New York on 2027-03-14 and in Berlin on 2027-03-28. It ends on 2027-11-07 and 2027-10-31.
  it.each([
    ["America/New_York", "2027-01-05 09:00", "2027-01-05T14:00:00.000Z"],
    ["America/New_York", "2027-03-20 09:00", "2027-03-20T13:00:00.000Z"],
    ["America/New_York", "2027-03-28 02:30", "2027-03-28T06:30:00.000Z"],
    ["America/New_York", "2027-11-07 09:00", "2027-11-07T14:00:00.000Z"],
    ["Europe/Berlin", "2027-01-05 09:00", "2027-01-05T08:00:00.000Z"],
    ["Europe/Berlin", "2027-03-14 02:30", "2027-03-14T01:30:00.000Z"],
    ["Europe/Berlin", "2027-03-29 09:00", "2027-03-29T07:00:00.000Z"],
    ["Europe/Berlin", "2027-11-01 09:00", "2027-11-01T08:00:00.000Z"],
    ["UTC", "2027-03-28 02:30", "2027-03-28T02:30:00.000Z"],
    ["UTC", "2027-07-01 09:00", "2027-07-01T09:00:00.000Z"],
  ])("a machine in %s runs at %s", (there, typed, runAt) => {
    const zone = zoneOf(there, NOW);
    expect(zone.other).toBe(there === here ? null : there);
    const read = readSchedule(typed, NOW, zone);
    expect(read).toEqual({ ok: true, schedule: { type: "once", runAt } });
    const at = Date.parse(runAt);
    expect(moment(at, NOW, zone)).toBe(typed);
    const once = { type: "once", runAt } as const;
    expect(whenOf({ schedule: once, when: scheduleWords(once) }, zone)).toBe(`Once, ${typed}`);
  });

  it("counts tomorrow, days and hours there", () => {
    // Berlin already has the 30th, New York still the 29th.
    const now = Date.parse("2026-12-30T01:00:00Z");
    const runAt = (typed: string, there: string) => {
      const read = readSchedule(typed, now, zoneOf(there, now));
      return read.ok && read.schedule.type === "once" ? read.schedule.runAt : null;
    };
    expect(runAt("tomorrow 9:00", "America/New_York")).toBe("2026-12-30T14:00:00.000Z");
    expect(runAt("tomorrow 9:00", "Europe/Berlin")).toBe("2026-12-31T08:00:00.000Z");
    expect(runAt("tomorrow 9:00", "UTC")).toBe("2026-12-31T09:00:00.000Z");
    expect(runAt("3h", "America/New_York")).toBe("2026-12-30T04:00:00.000Z");
    const before = Date.parse("2027-03-13T17:00:00Z");
    const over = readSchedule("1 day", before, zoneOf("America/New_York", before));
    // Noon there on both days, 23 hours apart.
    expect(over).toMatchObject({ schedule: { runAt: "2027-03-14T16:00:00.000Z" } });
  });
});
