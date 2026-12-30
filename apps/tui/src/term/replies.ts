import type { Rgb } from "./types.ts";

/** What a terminal answers to our questions. None of it is ever shown or treated as a key. */
export type Reply =
  | { readonly kind: "attributes"; readonly values: ReadonlyArray<number> }
  | { readonly kind: "secondary"; readonly values: ReadonlyArray<number> }
  | { readonly kind: "mode"; readonly mode: number; readonly state: number }
  | { readonly kind: "keyboard"; readonly flags: number }
  | { readonly kind: "modify-keys"; readonly level: number }
  | { readonly kind: "version"; readonly text: string }
  | { readonly kind: "termcap"; readonly name: string; readonly value: string | null }
  | { readonly kind: "style"; readonly sgr: string }
  | {
      readonly kind: "color";
      readonly slot: number | "foreground" | "background";
      readonly rgb: Rgb;
    }
  | { readonly kind: "cursor"; readonly row: number; readonly column: number }
  | { readonly kind: "cursor-shape"; readonly number: number }
  | { readonly kind: "status" }
  | { readonly kind: "scheme"; readonly dark: boolean }
  | {
      readonly kind: "pixels";
      readonly of: "window" | "cell";
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: "resize";
      readonly columns: number;
      readonly rows: number;
      readonly width: number;
      readonly height: number;
    }
  | { readonly kind: "graphics"; readonly id: number; readonly ok: boolean }
  | { readonly kind: "command"; readonly number: number; readonly body: string }
  | { readonly kind: "unknown"; readonly bytes: string };

const numbers = (text: string) => text.split(";").map((part) => Number.parseInt(part, 10) || 0);

/** Replies that look like `CSI … letter`. Returns null for anything else, which may be a key. */
export function csiReply(
  prefix: string,
  parameters: string,
  middle: string,
  final: string,
): Reply | null {
  const values = numbers(parameters);
  const [first = 0, second = 0, third = 0, fourth = 0, fifth = 0] = values;
  switch (`${prefix}${middle}${final}`) {
    case "?c":
      return { kind: "attributes", values };
    case ">c":
      return { kind: "secondary", values };
    case "?u":
      return { kind: "keyboard", flags: first };
    case "?$y":
      return { kind: "mode", mode: first, state: second };
    case ">m":
      return first === 4 ? { kind: "modify-keys", level: second } : null;
    case "?n":
      return first === 997 ? { kind: "scheme", dark: second !== 2 } : null;
    case "n":
      return { kind: "status" };
    // `CSI 1;2R` is Shift+F3 in xterm, so we never ask while the cursor is in the first row.
    case "R":
      return first > 1 ? { kind: "cursor", row: first, column: second } : null;
    case "t":
      if (first === 48 && values.length >= 3)
        return { kind: "resize", rows: second, columns: third, height: fourth, width: fifth };
      if (first === 4) return { kind: "pixels", of: "window", height: second, width: third };
      if (first === 6) return { kind: "pixels", of: "cell", height: second, width: third };
      return null;
    default:
      return null;
  }
}

const HEX = /^(?:[0-9a-f]{2})*$/i;
const fromHex = (hex: string) => (HEX.test(hex) ? Buffer.from(hex, "hex").toString("latin1") : "");

/** `rgb:ffff/8080/0000`, `rgb:ff/80/00`, `rgba:…` or `#ff8000`. */
export function parseColor(text: string): Rgb | null {
  const parts =
    /^rgba?:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})/i.exec(text) ??
    /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (parts === null) return null;
  const channel = (hex: string) =>
    Math.round((Number.parseInt(hex, 16) * 255) / (16 ** hex.length - 1));
  return [channel(parts[1]!), channel(parts[2]!), channel(parts[3]!)];
}

/** Replies that carry a string: `OSC`, `DCS` and `APC`. */
export function stringReplies(introducer: string, body: string): ReadonlyArray<Reply> {
  const unknown: ReadonlyArray<Reply> = [{ kind: "unknown", bytes: `${introducer}${body}` }];
  if (introducer === "_") {
    const found = /^G(?:[^;]*,)?i=(\d+)[^;]*;(.*)$/s.exec(body);
    return found === null
      ? unknown
      : [{ kind: "graphics", id: Number(found[1]), ok: found[2] === "OK" }];
  }
  if (introducer === "P") {
    if (body.startsWith(">|")) return [{ kind: "version", text: body.slice(2) }];
    const style = /^1\$r([\d:;]*)m$/.exec(body);
    if (style !== null) return [{ kind: "style", sgr: style[1]! }];
    const shape = /^1\$r(\d) q$/.exec(body);
    if (shape !== null) return [{ kind: "cursor-shape", number: Number(shape[1]) }];
    const termcap = /^([01])\+r(.*)$/s.exec(body);
    if (termcap === null) return unknown;
    return termcap[2]!.split(";").map((entry) => {
      const [name = "", value = ""] = entry.split("=");
      return {
        kind: "termcap",
        name: fromHex(name),
        value: termcap[1] === "1" ? fromHex(value) : null,
      };
    });
  }
  const command = /^(\d+)(?:[;:](.*))?$/s.exec(body);
  if (command === null) return unknown;
  const number = Number(command[1]);
  const rest = command[2] ?? "";
  if (number === 10 || number === 11) {
    const rgb = parseColor(rest);
    return rgb === null
      ? unknown
      : [{ kind: "color", slot: number === 10 ? "foreground" : "background", rgb }];
  }
  if (number === 4) {
    const pairs = rest.split(";");
    const colors: Array<Reply> = [];
    for (let index = 0; index + 1 < pairs.length; index += 2) {
      const rgb = parseColor(pairs[index + 1]!);
      if (rgb !== null) colors.push({ kind: "color", slot: Number(pairs[index]), rgb });
    }
    return colors.length === 0 ? unknown : colors;
  }
  return [{ kind: "command", number, body: rest }];
}
