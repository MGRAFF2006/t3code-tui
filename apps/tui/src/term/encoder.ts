import { paletteColor, to16, to256 } from "./color.ts";
import type { Capabilities, CellStyle, FrameEncoder, Rgb } from "./types.ts";

const ST = "\x1b\\";
const CHUNK = 4096;

/** Only what a link may consist of, so that no address can end the sequence and start its own. */
function safeLink(link: string): string {
  const address = encodeURI(link.toWellFormed().replace(/[\x00-\x20\x7f-\x9f]/g, "")).replace(
    /%25/g,
    "%",
  );
  return address.length > 2000 ? "" : address;
}

export function createEncoder(
  capabilities: () => Capabilities,
  wrap: (sequence: string) => string,
  onImage: () => void,
) {
  let known = capabilities();
  let cache = new WeakMap<CellStyle, string>();
  let colors = new Map<string, string>();

  const color = (value: Rgb | number | null, base: 30 | 40): string => {
    if (value === null || known.colors === "none") return "";
    const key = `${base};${typeof value === "number" ? value : value.join(",")}`;
    const cached = colors.get(key);
    if (cached !== undefined) return cached;
    const code = colorCode(value, base, known);
    colors.set(key, code);
    return code;
  };

  const attributes = (style: CellStyle): string => {
    const cached = cache.get(style);
    if (cached !== undefined) return cached;
    const underline =
      style.underline === "none"
        ? ""
        : style.underline === "single" || !known.styledUnderline
          ? ";4"
          : style.underline === "curly"
            ? ";4:3"
            : ";4:4";
    const sequence = `\x1b[0${style.bold ? ";1" : ""}${style.dim ? ";2" : ""}${style.italic ? ";3" : ""}${underline}${style.reverse ? ";7" : ""}${style.strike ? ";9" : ""}${color(style.fg, 30)}${color(style.bg, 40)}m`;
    cache.set(style, sequence);
    return sequence;
  };

  const encoder: FrameEncoder = {
    moveTo: (x, y) => `\x1b[${y + 1};${x + 1}H`,
    // Clearing "all" would make Kitty and Ghostty throw away the images as well, even their data.
    clear: () => "\x1b[0m\x1b[H\x1b[J",
    clearLine: () => "\x1b[K",
    style(next, previous) {
      const current = capabilities();
      if (current !== known) {
        known = current;
        cache = new WeakMap();
        colors = new Map();
      }
      const from = previous === null ? "\x1b[0m" : attributes(previous);
      const to = next === null ? "\x1b[0m" : attributes(next);
      const oldLink = previous?.link ?? null;
      const newLink = next?.link ?? null;
      const link =
        oldLink === newLink || !known.links
          ? ""
          : `\x1b]8;;${newLink === null ? "" : safeLink(newLink)}${ST}`;
      return `${from === to ? "" : to}${link}`;
    },
    image: {
      transmit(id, png) {
        onImage();
        const data = Buffer.from(png.buffer, png.byteOffset, png.byteLength).toString("base64");
        let sequence = "";
        for (let at = 0; at < data.length; at += CHUNK) {
          const more = at + CHUNK < data.length ? 1 : 0;
          const head = at === 0 ? `a=t,t=d,f=100,i=${id},q=2,m=${more}` : `m=${more}`;
          sequence += wrap(`\x1b_G${head};${data.slice(at, at + CHUNK)}${ST}`);
        }
        return sequence;
      },
      place: (id, rect) =>
        `\x1b[${rect.y + 1};${rect.x + 1}H${wrap(`\x1b_Ga=p,i=${id},p=1,c=${rect.width},r=${rect.height},C=1,q=2${ST}`)}`,
      hide: (id) => wrap(`\x1b_Ga=d,d=i,i=${id},q=2${ST}`),
      remove: (id) => wrap(`\x1b_Ga=d,d=I,i=${id},q=2${ST}`),
    },
  };
  return encoder;
}

function colorCode(value: Rgb | number, base: 30 | 40, known: Capabilities): string {
  if (typeof value !== "number") {
    if (known.colors === "true") return `;${base + 8};2;${value.join(";")}`;
    const index = known.colors === "256" ? to256(value) : to16(value, known.palette);
    return colorCode(index, base, known);
  }
  if (value < 8) return `;${base + value}`;
  if (value < 16) return `;${base + 60 + value - 8}`;
  if (known.colors === "16") {
    return colorCode(to16(paletteColor(value, known.palette), known.palette), base, known);
  }
  return `;${base + 8};5;${value}`;
}
