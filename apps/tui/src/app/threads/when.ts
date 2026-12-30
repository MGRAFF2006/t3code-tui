/** Reads a time as people write it: `3h`, `2 days`, `18:00`, `tomorrow 9`, `friday`, `2027-01-05 09:00`. */
// oxlint-disable effecttsgo/global-date -- a calendar, for a time that comes from outside
import { HERE, type Zone } from "../zone.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const UNITS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^m(?:in(?:ute)?s?)?$/u, MINUTE],
  [/^h(?:(?:ou)?rs?)?$/u, 60 * MINUTE],
  [/^d(?:ays?)?$/u, 0],
  [/^w(?:eeks?)?$/u, 0],
];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** For a day without a time. */
const MORNING = 9;

const HELP = "Write it like 3h, 2 days, 18:00, tomorrow 9:00, friday or 2027-01-05 09:00.";

interface Clock {
  readonly hours: number;
  readonly minutes: number;
}
function clockIn(text: string): Clock | null {
  const found = /^(\d{1,2})(?::(\d{2}))?$/u.exec(text);
  if (!found) return null;
  const [hours, minutes] = [Number(found[1]), Number(found[2] ?? 0)];
  return hours < 24 && minutes < 60 ? { hours, minutes } : null;
}

export type When =
  | { readonly ok: true; readonly at: number }
  | { readonly ok: false; readonly message: string };

/** `zone` is whose clock it is: ours, or that of a machine. */
export function readWhen(typed: string, now: number, zone: Zone = HERE): When {
  const text = typed.trim().toLowerCase().replace(/\s+/gu, " ");
  const no = (message = HELP): When => ({ ok: false, message });
  const today = zone.wall(now);
  const amount = /^(?:in )?(\d+) ?([a-z]+)$/u.exec(text);
  if (amount) {
    const many = Number(amount[1]);
    const unit = UNITS.findIndex(([words]) => words.test(amount[2]!));
    if (many === 0 || unit < 0) return no();
    // Days keep the time of day, also over a change of the clocks.
    const then =
      unit < 2
        ? now + many * UNITS[unit]![1]
        : zone.at(today + many * (unit === 3 ? 7 : 1) * DAY);
    return Number.isNaN(new Date(then).getTime()) ? no() : { ok: true, at: then };
  }
  const [first = "", ...rest] = text.replace(/ at /u, " ").split(" ");
  const at = (day: number, { hours, minutes }: Clock) =>
    zone.at(day - (day % DAY) + (hours * 60 + minutes) * MINUTE);
  const early = clockIn(first);
  if (early && first.includes(":") && rest.length === 0) {
    // An hour that is over means the one of tomorrow.
    const then = at(today, early);
    return { ok: true, at: then > now ? then : at(today + DAY, early) };
  }
  let day = today;
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(first);
  const weekday = first.length >= 3 ? DAYS.findIndex((name) => name.startsWith(first)) : -1;
  if (first === "tomorrow") day += DAY;
  else if (weekday >= 0) day += ((weekday - new Date(today).getUTCDay() + 7) % 7 || 7) * DAY;
  else if (isoDate) {
    const [year, month, date] = isoDate.slice(1).map(Number) as [number, number, number];
    day = Date.UTC(year, month - 1, date);
    if (new Date(day).getUTCMonth() !== month - 1 || new Date(day).getUTCDate() !== date)
      return no("There is no such day in the calendar.");
  } else if (first !== "today") return no();
  if (rest.length > 1) return no();
  const clock = rest[0] === undefined ? { hours: MORNING, minutes: 0 } : clockIn(rest[0]);
  if (clock === null) return no();
  const then = at(day, clock);
  return then <= now ? no("That time is over already.") : { ok: true, at: then };
}
