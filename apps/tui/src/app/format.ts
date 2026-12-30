/** Times as the screens write them. */
import { shorten } from "../ui/text/cells.ts";
import { HERE, type Zone } from "./zone.ts";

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
let hours: "24" | "12" = "24";
/** The clock of the person, for every time on every page. */
export const setClock = (next: "24" | "12"): void => {
  hours = next;
};
const onClock = (hour: number, minute: number) =>
  hours === "24"
    ? `${two(hour)}:${two(minute)}`
    : `${hour % 12 === 0 ? 12 : hour % 12}:${two(minute)} ${hour < 12 ? "AM" : "PM"}`;
/** The most cells a time takes, for columns of them. */
export const clockWidth = () => (hours === "24" ? 5 : 8);
// oxlint-disable effecttsgo/global-date -- local clock time for the person, no Effect in this layer
export function clockTime(at: number): string {
  const date = new Date(at);
  return onClock(date.getHours(), date.getMinutes());
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** When something will be: `18:00`, `Tomorrow 09:00`, `Monday 09:00`, `2027-01-14 09:00`, on the clock of `zone`. */
export function moment(at: number, now: number, zone: Zone = HERE): string {
  const wall = zone.wall(at);
  const date = new Date(wall);
  const time = onClock(date.getUTCHours(), date.getUTCMinutes());
  const days = Math.floor(wall / DAY) - Math.floor(zone.wall(now) / DAY);
  if (days === 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  if (days > 1 && days < 7) return `${WEEKDAYS[date.getUTCDay()]} ${time}`;
  return `${date.toISOString().slice(0, 10)} ${time}`;
}

/** The same inside of a sentence: `until tomorrow 09:00`. */
export const until = (at: number, now: number) =>
  `until ${moment(at, now).replace("Tomorrow", "tomorrow")}`;

/** A title inside of a sentence, which has to fit into one row with it. */
export const named = (title: string) => shorten(title, 24);

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number} ${number === 1 ? one : many}`;
