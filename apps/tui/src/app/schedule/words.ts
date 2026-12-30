/** The times of a task as the clock of its machine shows them. */
import type { ScheduledTask } from "../../client/areas/schedule/types.ts";
import type { Zone } from "../zone.ts";

/** T3's words for the schedule. A single moment in them would be one on our clock. */
export function whenOf({ schedule, when }: Pick<ScheduledTask, "schedule" | "when">, zone: Zone) {
  if (schedule.type !== "once" || zone.other === null) return when;
  // oxlint-disable-next-line effecttsgo/global-date -- a wall clock
  const wall = new Date(zone.wall(Date.parse(schedule.runAt))).toISOString();
  return `Once, ${wall.slice(0, 10)} ${wall.slice(11, 16)}`;
}
