/** Splits text into what a reader sees as one character (UAX #29) and says how many cells each takes: 0, 1 or 2. */
import { clean } from "./clean.ts";
import { CLASS } from "./unicode-classes.ts";
import { RUNS } from "./unicode-data.ts";

const SIZE = 0x20000;
const WIDE = CLASS.other * 4 + 2;
const NARROW = CLASS.other * 4 + 1;
const IGNORED = CLASS.extend * 4;

/** Per code point: class * 4 + width. */
const PROPERTIES = (() => {
  const table = new Uint8Array(SIZE);
  let at = 0;
  for (const run of RUNS.split(" ")) {
    const length = Number.parseInt(run.slice(0, -1), 36);
    table.fill(run.charCodeAt(run.length - 1) - 0x3b, at, at + length);
    at += length;
  }
  return table;
})();

function property(code: number): number {
  if (code < SIZE) return PROPERTIES[code]!;
  if (code < 0x3fffe) return WIDE;
  return code >= 0xe0000 && code < 0xe1000 ? IGNORED : NARROW;
}

const VARIANT_EMOJI = 0xfe0f;
const KEYCAP = 0x20e3;

/** Where the cluster found by `step` ends, and its cells. Kept outside of a result object: this runs per character. */
export let stepEnd = 0;
export let stepWidth = 0;

/** Finds the cluster that starts at `start`. The text must be clean. */
export function step(text: string, start: number): void {
  let code = text.codePointAt(start)!;
  let end = start + (code > 0xffff ? 2 : 1);
  const first = property(code);
  let before = first >> 2;
  let width = first & 3;
  const base = before;
  let regions = before === CLASS.region ? 1 : 0;
  // Rule GB11: 1 after a pictograph, 2 after its joiner. Rule GB9c: 1 after a consonant, 2 after its linker.
  let pictograph = before === CLASS.pictograph ? 1 : 0;
  let conjunct = before === CLASS.consonant ? 1 : 0;
  let emoji = false;

  while (end < text.length) {
    code = text.codePointAt(end)!;
    if (code < 0x300 && before !== CLASS.prepend) break;
    const found = property(code);
    const next = found >> 2;
    let extends_ = false;
    switch (next) {
      case CLASS.control:
        break;
      case CLASS.extend:
      case CLASS.extendPlain:
      case CLASS.linker:
      case CLASS.joiner:
      case CLASS.spacing:
        extends_ = before !== CLASS.control;
        break;
      case CLASS.region:
        extends_ = before === CLASS.region && regions % 2 === 1;
        break;
      case CLASS.hangulL:
      case CLASS.hangulLV:
      case CLASS.hangulLVT:
        extends_ = before === CLASS.hangulL;
        break;
      case CLASS.hangulV:
        extends_ =
          before === CLASS.hangulL || before === CLASS.hangulLV || before === CLASS.hangulV;
        break;
      case CLASS.hangulT:
        extends_ =
          before === CLASS.hangulLV ||
          before === CLASS.hangulV ||
          before === CLASS.hangulLVT ||
          before === CLASS.hangulT;
        break;
      case CLASS.pictograph:
        extends_ = pictograph === 2;
        break;
      case CLASS.consonant:
        extends_ = conjunct === 2;
        break;
    }
    if (!extends_ && !(before === CLASS.prepend && next !== CLASS.control)) break;

    if (next === CLASS.region) regions++;
    if (next === CLASS.pictograph) pictograph = 1;
    else if (next === CLASS.joiner) pictograph = pictograph === 1 ? 2 : 0;
    else if (next !== CLASS.extend && next !== CLASS.extendPlain && next !== CLASS.linker)
      pictograph = 0;
    if (next === CLASS.consonant) conjunct = 1;
    else if (next === CLASS.linker) conjunct = conjunct > 0 ? 2 : 0;
    else if (next !== CLASS.extend && next !== CLASS.joiner) conjunct = 0;
    if (code === VARIANT_EMOJI && base === CLASS.pictograph) emoji = true;
    if (code === KEYCAP) emoji = true;
    width += found & 3;
    before = next;
    end += code > 0xffff ? 2 : 1;
  }
  stepEnd = end;
  stepWidth = emoji || width > 2 ? 2 : width;
}

const ASCII = /^[\x20-\x7e]*$/;

/** Cells the text takes. */
export function measure(text: string): number {
  if (ASCII.test(text)) return text.length;
  const safe = clean(text);
  let width = 0;
  for (let at = 0; at < safe.length; at = stepEnd) {
    step(safe, at);
    width += stepWidth;
  }
  return width;
}

export interface Cluster {
  readonly text: string;
  readonly width: number;
}

/** The clusters of the cleaned text, for code that is not in the drawing path. */
export function clusters(text: string): ReadonlyArray<Cluster> {
  const safe = clean(text);
  const found: Array<Cluster> = [];
  for (let at = 0; at < safe.length; at = stepEnd) {
    step(safe, at);
    found.push({ text: safe.slice(at, stepEnd), width: stepWidth });
  }
  return found;
}

/** The longest start of the text that fits into `max` cells. */
export function take(text: string, max: number): string {
  const safe = clean(text);
  if (ASCII.test(safe)) return safe.slice(0, Math.max(0, max));
  let left = max;
  let at = 0;
  while (at < safe.length) {
    step(safe, at);
    if (stepWidth > left) break;
    left -= stepWidth;
    at = stepEnd;
  }
  return safe.slice(0, at);
}

/** The text cut to `max` cells. What is cut off ends in an ellipsis. */
export function shorten(text: string, max: number): string {
  if (measure(text) <= max) return clean(text);
  return max < 1 ? "" : `${take(text, max - 1).trimEnd()}…`;
}
