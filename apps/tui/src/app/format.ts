/** Times as the screens write them. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `2m`, `3h`, `5d`, `12w`: at most four cells. */
export function age(from: number, now: number): string {
  const past = Math.max(0, now - from);
  if (past < MINUTE) return "now";
  if (past < HOUR) return `${Math.floor(past / MINUTE)}m`;
  if (past < DAY) return `${Math.floor(past / HOUR)}h`;
  if (past < 60 * DAY) return `${Math.floor(past / DAY)}d`;
  return past < 730 * DAY
    ? `${Math.floor(past / (7 * DAY))}w`
    : `${Math.floor(past / (365 * DAY))}y`;
}

/** Counts up while something runs: `12s`, `2m 14s`, `1h 05m`. */
export function running(from: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - from) / 1_000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

const two = (value: number) => String(value).padStart(2, "0");
// oxlint-disable effecttsgo/global-date -- local clock time for the person, no Effect in this layer
export function clockTime(at: number): string {
  const date = new Date(at);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** When something will be: `18:00`, `Tomorrow 09:00`, `Monday 09:00`, `2027-01-14 09:00`. */
export function moment(at: number, now: number): string {
  const date = new Date(at);
  const today = new Date(now);
  const days = Math.round(
    (new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
      DAY,
  );
  if (days === 0) return clockTime(at);
  if (days === 1) return `Tomorrow ${clockTime(at)}`;
  if (days > 1 && days < 7) return `${WEEKDAYS[date.getDay()]} ${clockTime(at)}`;
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${clockTime(at)}`;
}

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number} ${number === 1 ? one : many}`;
