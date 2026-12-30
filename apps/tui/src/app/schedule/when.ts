/** When a task runs, as people write it. What the list shows can be written again. */
// oxlint-disable effecttsgo/global-date -- the moment that was read, as T3 wants it
import type { ScheduledTaskUpsertSchedule } from "@t3tools/contracts/scheduledTask";
import { readWhen } from "../threads/when.ts";
import type { Zone } from "../zone.ts";

export const WHEN_HELP =
  "Write it like daily 06:30, weekdays 9:00, mon thu 18:00, every 30 minutes, tomorrow 9:00, 2027-01-05 09:00 or webhook.";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const GROUPS: Readonly<Record<string, ReadonlyArray<number>>> = {
  daily: [],
  weekdays: [1, 2, 3, 4, 5],
  weekends: [6, 0],
};
const MINUTE = 60_000;
const UNITS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^m(?:in(?:ute)?s?)?$/u, MINUTE],
  [/^h(?:(?:ou)?rs?)?$/u, 60 * MINUTE],
  [/^d(?:ays?)?$/u, 24 * 60 * MINUTE],
  [/^w(?:eeks?)?$/u, 7 * 24 * 60 * MINUTE],
];

export type Read =
  | { readonly ok: true; readonly schedule: ScheduledTaskUpsertSchedule }
  | { readonly ok: false; readonly message: string };
const NO: Read = { ok: false, message: WHEN_HELP };

const two = (value: number) => String(value).padStart(2, "0");
function timeIn(text: string | undefined): string | null {
  const found = /^(\d{1,2})(?::(\d{2}))?$/u.exec(text ?? "");
  if (!found) return null;
  const [hours, minutes] = [Number(found[1]), Number(found[2] ?? 0)];
  return hours < 24 && minutes < 60 ? `${two(hours)}:${two(minutes)}` : null;
}

/** `30 minutes`, `1 hour 30 minutes`, `hour`, `2h` */
function intervalIn(text: string): number | null {
  const parts = [...text.matchAll(/(\d*) ?([a-z]+)/gu)];
  if (parts.map(([part]) => part).join(" ") !== text) return null;
  let sum = 0;
  for (const [, many, name] of parts) {
    const size = UNITS.find(([words]) => words.test(name!))?.[1];
    if (size === undefined) return null;
    sum += (many === "" ? 1 : Number(many)) * size;
  }
  return sum;
}

function daysIn(words: ReadonlyArray<string>): ReadonlyArray<number> | null {
  const [only = ""] = words;
  if (words.length === 1 && GROUPS[only]) return GROUPS[only];
  const days = words.map((word) =>
    word.length < 3 ? -1 : DAYS.findIndex((day) => day.startsWith(word)),
  );
  return days.length === 0 || days.includes(-1) ? null : [...new Set(days)];
}

/** Every time of day is one on the clock of the machine. */
export function readSchedule(typed: string, now: number, zone: Zone): Read {
  const text = typed
    .toLowerCase()
    .replace(/,| at /gu, " ")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/^every day\b/u, "daily");
  if (/^(?:on )?(?:a )?webhook$/u.test(text)) return { ok: true, schedule: { type: "webhook" } };
  if (text.startsWith("every ")) {
    const everyMs = intervalIn(text.slice("every ".length));
    if (everyMs !== null)
      return everyMs < MINUTE
        ? { ok: false, message: "A minute is the shortest time between two runs." }
        : { ok: true, schedule: { type: "interval", everyMs } };
  }
  const words = text.replace(/^every /u, "").split(" ");
  const days = daysIn(words.slice(0, -1));
  if (days !== null) {
    const timeOfDay = timeIn(words.at(-1));
    if (timeOfDay === null) return NO;
    return {
      ok: true,
      schedule: { type: "fixed_time", timeOfDay, ...(days.length > 0 && { weekdays: days }) },
    };
  }
  if (daysIn(words) !== null) return { ok: false, message: "Write the time of day behind it too." };
  const once = readWhen(text.replace(/^once /u, ""), now, zone);
  if (once.ok)
    return {
      ok: true,
      schedule: { type: "once", runAt: new Date(once.at).toISOString() },
    };
  return once.message.startsWith("Write it") ? NO : once;
}
