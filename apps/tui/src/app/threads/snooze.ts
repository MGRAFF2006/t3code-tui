/** When a snoozed thread comes back. The choices are the defaults of the desktop app. */
// oxlint-disable effecttsgo/global-date -- days and hours of the person's own calendar
import { clockTime, moment } from "../format.ts";

export interface SnoozeChoice {
  readonly label: string;
  readonly when: string;
  readonly until: number;
}

const HOUR = 3_600_000;

function dayAt(now: number, days: number, hour: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, hour).getTime();
}

export function snoozeChoices(now: number): ReadonlyArray<SnoozeChoice> {
  const evening = dayAt(now, 0, 18);
  const toMonday = (8 - new Date(now).getDay()) % 7 || 7;
  const choices = [
    { label: "1 hour", until: now + HOUR },
    { label: "3 hours", until: now + 3 * HOUR },
    ...(evening > now ? [{ label: "This evening", until: evening }] : []),
    { label: "Tomorrow", until: dayAt(now, 1, 9) },
    ...(toMonday > 1 ? [{ label: "Next week", until: dayAt(now, toMonday, 9) }] : []),
  ];
  return choices
    .toSorted((a, b) => a.until - b.until)
    .map(({ label, until }) => ({
      label,
      until,
      when: label === "Tomorrow" ? clockTime(until) : moment(until, now),
    }));
}
