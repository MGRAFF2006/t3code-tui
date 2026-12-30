/** A schedule in words. The rule is `scheduleLabel` in apps/web and `formatScheduledTaskInterval` in apps/mobile. */
import {
  type ScheduledTaskSchedule,
  scheduledTaskEffectiveIntervalMs,
} from "@t3tools/contracts/scheduledTask";

const MINUTE = 60_000;
const UNITS = [
  ["week", 7 * 24 * 60 * MINUTE],
  ["day", 24 * 60 * MINUTE],
  ["hour", 60 * MINUTE],
  ["minute", MINUTE],
  ["second", 1_000],
] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (value: number) => String(value).padStart(2, "0");

function every(milliseconds: number): string {
  let rest = scheduledTaskEffectiveIntervalMs(milliseconds);
  const parts: Array<string> = [];
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    if (count === 0) continue;
    rest %= size;
    if (count === 1 && rest === 0 && parts.length === 0) return `Every ${unit}`;
    parts.push(`${count} ${unit}${count === 1 ? "" : "s"}`);
  }
  return `Every ${parts.join(" ")}`;
}

/** Local time, as everywhere in this client. */
function moment(iso: string): string {
  // oxlint-disable-next-line effecttsgo/global-date -- a stored time for display
  const at = new Date(iso);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

export function scheduleWords(schedule: ScheduledTaskSchedule): string {
  switch (schedule.type) {
    case "webhook":
      return "On webhook";
    case "once":
      return `Once, ${moment(schedule.runAt)}`;
    case "interval":
      return every(schedule.everyMs);
    case "fixed_time": {
      const time = schedule.timeOfDay.padStart(5, "0");
      // T3 counts from Sunday; a week here begins on Monday.
      const days = [...new Set(schedule.weekdays ?? [])].toSorted(
        (left, right) => ((left + 6) % 7) - ((right + 6) % 7),
      );
      if (days.length === 0 || days.length === 7) return `Every day at ${time}`;
      if (days.join() === "1,2,3,4,5") return `Weekdays at ${time}`;
      return `${days.map((day) => DAYS[day]).join(", ")} at ${time}`;
    }
  }
}
