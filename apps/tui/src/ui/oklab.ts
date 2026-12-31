/** OKLab, where the distance of two colours is how different they look: about 0.02 is just seen, 0.1 is another colour. */
import type { Rgb } from "../term/types.ts";

type Lab = readonly [light: number, red: number, yellow: number];

const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const curved = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

export function toLab(color: Rgb): Lab {
  const [r, g, b] = color.map((channel) => linear(channel / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function difference(one: Rgb, other: Rgb): number {
  const a = toLab(one);
  const b = toLab(other);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function fromLch(light: number, chroma: number, hue: number): Rgb {
  const red = chroma * Math.cos((hue * Math.PI) / 180);
  const yellow = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (light + 0.3963377774 * red + 0.2158037573 * yellow) ** 3;
  const m = (light - 0.1055613458 * red - 0.0638541728 * yellow) ** 3;
  const s = (light - 0.0894841775 * red - 1.291485548 * yellow) ** 3;
  const channel = (value: number) => Math.round(255 * curved(Math.max(0, Math.min(1, value))));
  return [
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** The two forms T3's themes are written in: `oklch(0.79 0.13 157)` and `#1b4ed8`. null: another one. */
export function parseColor(text: string): Rgb | null {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/iu.exec(text.trim());
  if (hex) return hex.slice(1).map((part) => Number.parseInt(part, 16)) as unknown as Rgb;
  const lch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/u.exec(text.trim());
  return lch && fromLch(Number(lch[1]), Number(lch[2]), Number(lch[3]));
}
