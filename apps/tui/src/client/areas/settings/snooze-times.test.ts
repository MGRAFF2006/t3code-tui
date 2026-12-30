import { DEFAULT_SNOOZE_PRESETS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { readSnoozeTimes, writeSnoozeTimes } from "./snooze-times.ts";

it("reads what it wrote, and what people write", () => {
  const usual = writeSnoozeTimes(DEFAULT_SNOOZE_PRESETS);
  expect(usual).toBe("1h, 3h, today 18:00, tomorrow 09:00, monday 09:00");
  expect(readSnoozeTimes(usual)).toEqual(DEFAULT_SNOOZE_PRESETS);
  expect(readSnoozeTimes(" 90 min,2 days, Fri 7:05 ,")).toEqual([
    { kind: "after", minutes: 90 },
    { kind: "after", minutes: 2880 },
    { kind: "at", day: "friday", time: "07:05" },
  ]);
  expect(readSnoozeTimes("")).toEqual([]);
});

it.each(["soon", "0m", "31d", "monday 25:00", "18:00", "1h 3h"])("refuses %s", (text) => {
  expect(readSnoozeTimes(text)).toContain("is no time to snooze for");
});
