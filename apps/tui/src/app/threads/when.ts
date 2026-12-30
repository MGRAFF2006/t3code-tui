/** Reads a time as people write it: `3h`, `2 days`, `18:00`, `tomorrow 9`, `friday`, `2027-01-05 09:00`. */
// oxlint-disable effecttsgo/global-date -- the calendar of this terminal, for a time that comes from outside
const MINUTE = 60_000;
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

export function readWhen(typed: string, now: number): When {
  const text = typed.trim().toLowerCase().replace(/\s+/gu, " ");
  const no = (message = HELP): When => ({ ok: false, message });
  const amount = /^(?:in )?(\d+) ?([a-z]+)$/u.exec(text);
  if (amount) {
    const many = Number(amount[1]);
    const unit = UNITS.findIndex(([words]) => words.test(amount[2]!));
    if (many === 0 || unit < 0) return no();
    // Days keep the time of day, also over a change of the clocks.
    const then = new Date(now);
    if (unit < 2) then.setTime(now + many * UNITS[unit]![1]);
    else then.setDate(then.getDate() + many * (unit === 3 ? 7 : 1));
    return Number.isNaN(then.getTime()) ? no() : { ok: true, at: then.getTime() };
  }
  const [first = "", ...rest] = text.replace(/ at /u, " ").split(" ");
  const day = new Date(now);
  let clock: Clock | null = { hours: MORNING, minutes: 0 };
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(first);
  const weekday = first.length >= 3 ? DAYS.findIndex((name) => name.startsWith(first)) : -1;
  if (clockIn(first)?.hours !== undefined && first.includes(":") && rest.length === 0) {
    clock = clockIn(first)!;
    day.setHours(clock.hours, clock.minutes, 0, 0);
    // An hour that is over means the one of tomorrow.
    if (day.getTime() <= now) day.setDate(day.getDate() + 1);
    return { ok: true, at: day.getTime() };
  }
  if (first === "tomorrow") day.setDate(day.getDate() + 1);
  else if (weekday >= 0) day.setDate(day.getDate() + ((weekday - day.getDay() + 7) % 7 || 7));
  else if (isoDate) {
    const [year, month, date] = isoDate.slice(1).map(Number) as [number, number, number];
    day.setFullYear(year, month - 1, date);
    if (day.getMonth() !== month - 1 || day.getDate() !== date)
      return no("There is no such day in the calendar.");
  } else if (first !== "today") return no();
  if (rest.length > 1) return no();
  if (rest[0] !== undefined) clock = clockIn(rest[0]);
  if (clock === null) return no();
  day.setHours(clock.hours, clock.minutes, 0, 0);
  return day.getTime() <= now ? no("That time is over already.") : { ok: true, at: day.getTime() };
}
