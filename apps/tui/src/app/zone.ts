/** The clock on the wall, here or on a machine in another place. */
// oxlint-disable effecttsgo/global-date -- wall clocks, for display and for what somebody types
const DAY = 86_400_000;

/**
 * Days and times of day are counted on `wall` times: milliseconds in which every day has 24 hours, read with the UTC methods
 * of `Date`. Only the way there and back knows when clocks are changed.
 */
export interface Zone {
  /** Its name, when its clock shows another time than ours. */
  readonly other: string | null;
  readonly wall: (at: number) => number;
  /** An hour that is skipped counts as the one after it, an hour that comes twice as the first one. */
  readonly at: (wall: number) => number;
}

export const HERE: Zone = {
  other: null,
  wall: (at) => at - new Date(at).getTimezoneOffset() * 60_000,
  at: (wall) => {
    const date = new Date(wall);
    return new Date(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ).getTime();
  },
};

/** The zone of a machine. One that only the machine knows counts as ours. */
export function zoneOf(name: string | null, now: number): Zone {
  if (name === null) return HERE;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    return HERE;
  }
  const wall = (at: number) => {
    const parts = format.formatToParts(at);
    const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const seconds = Date.UTC(
      of("year"),
      of("month") - 1,
      of("day"),
      of("hour"),
      of("minute"),
      of("second"),
    );
    return seconds + (((at % 1_000) + 1_000) % 1_000);
  };
  // Two names can have the same clock. Every month of the next year shows whether they really do.
  const isOurs = Array.from({ length: 13 }, (_, month) => now + month * 30 * DAY).every(
    (at) => wall(at) === HERE.wall(at),
  );
  if (isOurs) return HERE;
  return {
    other: name,
    wall,
    at: (wanted) => {
      const ahead = (at: number) => wall(at) - at;
      const before = wanted - ahead(wanted - DAY);
      const after = wanted - ahead(wanted + DAY);
      return wall(before) === wanted || wall(after) !== wanted ? before : after;
    },
  };
}
