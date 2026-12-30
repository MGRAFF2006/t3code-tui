/** How long a thread can be snoozed for, as one line: `1h, today 18:00, monday 09:00`. T3 keeps a list. */
import {
  MAX_SNOOZE_PRESET_MINUTES,
  MAX_SNOOZE_PRESETS,
  type SnoozePresetDay,
  type SnoozePresetSetting,
} from "@t3tools/contracts/settings";

const DAYS: ReadonlyArray<SnoozePresetDay> = [
  "today",
  "tomorrow",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const UNITS: Readonly<Record<string, number>> = { m: 1, h: 60, d: 24 * 60 };
const HELP = "Write times like 90m, 3h, 2d, today 18:00 or monday 09:00, with commas between.";

const words = (one: SnoozePresetSetting) => {
  if (one.kind === "at") return `${one.day} ${one.time}`;
  if (one.minutes % (24 * 60) === 0) return `${one.minutes / (24 * 60)}d`;
  return one.minutes % 60 === 0 ? `${one.minutes / 60}h` : `${one.minutes}m`;
};
export const writeSnoozeTimes = (presets: ReadonlyArray<SnoozePresetSetting>): string =>
  presets.map(words).join(", ");

function readOne(text: string): SnoozePresetSetting | null {
  const after = /^(\d+)\s*(m|h|d)[a-z]*$/u.exec(text);
  if (after) {
    const minutes = Number(after[1]) * UNITS[after[2]!]!;
    return minutes >= 1 && minutes <= MAX_SNOOZE_PRESET_MINUTES ? { kind: "after", minutes } : null;
  }
  const at = /^([a-z]{2,})\s+(\d{1,2}):(\d{2})$/u.exec(text);
  const day = at && DAYS.find((each) => each.startsWith(at[1]!));
  if (!at || !day || Number(at[2]) > 23 || Number(at[3]) > 59) return null;
  return { kind: "at", day, time: `${at[2]!.padStart(2, "0")}:${at[3]}` };
}

/** The list, or what is wrong. "Indefinitely" is always there and needs no entry. */
export function readSnoozeTimes(text: string): ReadonlyArray<SnoozePresetSetting> | string {
  const parts = text
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > MAX_SNOOZE_PRESETS) return `T3 keeps at most ${MAX_SNOOZE_PRESETS} of them.`;
  const read = parts.map(readOne);
  const wrong = read.indexOf(null);
  return wrong < 0
    ? read.filter((one) => one !== null)
    : `“${parts[wrong]}” is no time to snooze for. ${HELP}`;
}
