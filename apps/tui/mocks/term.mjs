// Cells, colours and text measuring for the mock screens. No dependencies.

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (s) => Array.from(seg.segment(s), (g) => g.segment);
export function gw(g) {
  const c = g.codePointAt(0);
  if (/\p{Emoji_Presentation}/u.test(g) || g.includes("\ufe0f")) return 2;
  if (
    (c >= 0x1100 && c <= 0x115f) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe6f) ||
    (c >= 0xff00 && c <= 0xff60) ||
    (c >= 0x20000 && c <= 0x3fffd)
  )
    return 2;
  return 1;
}
export const width = (s) => graphemes(s).reduce((n, g) => n + gw(g), 0);
/** Cuts to `w` columns and marks the cut. */
export function fit(s, w) {
  if (width(s) <= w) return s;
  if (w < 1) return "";
  let out = "";
  let n = 0;
  for (const g of graphemes(s)) {
    if (n + gw(g) > w - 1) break;
    out += g;
    n += gw(g);
  }
  return out.trimEnd() + "…";
}
export const segWidth = (segs) => segs.reduce((n, [t]) => n + width(t), 0);

/** `**bold**` and `` `code` `` to segments. */
export function md(text, base = "") {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((t) =>
      t.startsWith("**")
        ? [t.slice(2, -2), `${base} b`]
        : t.startsWith("`")
          ? [t, `${base} code`]
          : [t, base],
    );
}
/** Word wrap that keeps styles and breaks CJK anywhere. */
export function wrap(segs, w) {
  const words = [];
  for (const [t, st] of segs)
    for (const part of t.split(/( )/)) {
      if (!part) continue;
      const wide = graphemes(part).some((g) => gw(g) === 2);
      for (const p of wide ? graphemes(part) : [part]) words.push([p, st, wide]);
    }
  const lines = [[]];
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    let [t, st, wide] = words[i];
    let run = width(t);
    if (!wide) for (let j = i + 1; j < words.length && words[j][0] !== " " && !words[j][2]; j++) run += width(words[j][0]);
    const glued = i > 0 && words[i - 1][0] !== " " && !wide && !words[i - 1][2];
    if (n > 0 && n + (glued ? width(t) : run) > w) {
      const last = lines.at(-1);
      if (last.length && last.at(-1)[0] === " ") last.pop();
      lines.push([]);
      n = 0;
      if (t === " ") continue;
    }
    while (width(t) > w) {
      lines.at(-1).push([t.slice(0, w), st]);
      t = t.slice(w);
      lines.push([]);
    }
    lines.at(-1).push([t, st]);
    n += width(t);
  }
  return lines;
}

const rgb = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hue = (h) => {
  const [r, g, b] = rgb(h);
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d < 24) return null;
  const v = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (v * 60 + 360) % 360;
};

// The range in which people still call a colour by its name, and T3's own shade of it.
const HUES = {
  focus: { slot: "blue", from: 200, to: 245, own: "#6f9bff", light: "#2f5fe0" },
  work: { slot: "cyan", from: 170, to: 205, own: "#5cc4dd", light: "#0b7490" },
  done: { slot: "green", from: 85, to: 165, own: "#5fcf96", light: "#0a7a50" },
  need: { slot: "magenta", from: 255, to: 325, own: "#c792f5", light: "#8a3bd6" },
  woke: { slot: "yellow", from: 38, to: 65, own: "#ecc95c", light: "#986600" },
  fail: { slot: "red", from: 340, to: 380, own: "#f2777a", light: "#cc2f35" },
};
/** Neutrals come from the terminal. A hue comes from its theme if it still means the same there. */
export function palette({ bg, fg, ansi = {} }) {
  const p = { bg, fg };
  const towards = (from, min) => {
    let c = from;
    for (let t = 0.04; contrast(c, bg) < min && t <= 1; t += 0.04) c = mix(from, fg, t);
    return c;
  };
  p.dim = towards(mix(bg, fg, 0.42), 4.6);
  p.faint = mix(bg, fg, 0.24);
  p.hl = mix(bg, fg, 0.12);
  for (const [name, h] of Object.entries(HUES)) {
    const theirs = ansi[h.slot];
    const a = theirs && hue(theirs);
    const ok = a != null && ((a >= h.from && a <= h.to) || (a + 360 >= h.from && a + 360 <= h.to));
    p[name] = towards(ok ? theirs : lum(bg) > 0.4 ? h.light : h.own, 4.6);
  }
  p.addBg = mix(bg, p.done, 0.16);
  p.delBg = mix(bg, p.fail, 0.16);
  return p;
}

export const THEMES = {
  dark: { bg: "#101114", fg: "#e4e6eb" },
  light: { bg: "#fcfcfd", fg: "#202127" },
  // Mathis's own Alacritty colours. Its cyan is a green, so `work` falls back to ours.
  nordic: {
    bg: "#2e3440",
    fg: "#d8dee9",
    ansi: { red: "#bd6062", green: "#a3d6a9", yellow: "#f0dfaf", blue: "#8fb4d8", magenta: "#c7a9d9", cyan: "#b6d7a8" },
  },
  ansi16: { ansi: true },
  mono: { mono: true },
};
const ANSI16 = { focus: 34, work: 36, done: 32, need: 35, woke: 33, fail: 31, add: 32, del: 31 };
const ALIAS = { run: "fail", code: "fg", add: "done", del: "fail", limited: "woke" };

export function sgr(style, theme) {
  const t = THEMES[theme];
  const p = t.bg && palette(t);
  const out = ["0"];
  const names = (style ?? "").split(" ").filter(Boolean);
  const reversed = names.includes("hl") || names.includes("cur");
  for (const n of names) {
    if (n === "b") out.push("1");
    else if (n === "i") out.push("3");
    else if (n === "u") out.push("4");
    else if (n === "hl") {
      if (!p) out.push("7");
      else out.push("48;2;" + rgb(p.hl).join(";"));
    } else if (n === "cur") out.push("7");
    else if (n === "addBg" || n === "delBg") {
      if (p) out.push("48;2;" + rgb(p[n]).join(";"));
      else if (!t.mono) out.push(n === "addBg" ? "32" : "31");
    } else if (n === "dim" || n === "faint") {
      if (p) out.push("38;2;" + rgb(p[n]).join(";"));
      else if (!reversed) out.push("2");
    } else {
      const k = ALIAS[n] ?? n;
      if (k === "fg") continue;
      else if (p) out.push("38;2;" + rgb(p[k]).join(";"));
      else if (!t.mono && !reversed && ANSI16[k]) out.push(String(ANSI16[k]));
    }
  }
  return `\x1b[${out.join(";")}m`;
}

export class Screen {
  constructor(w, h) {
    Object.assign(this, { w, h, cursor: null });
    this.rows = Array.from({ length: h }, () => Array.from({ length: w }, () => [" ", ""]));
  }
  put(x, y, segs, max = this.w - x) {
    if (typeof segs === "string") segs = [[segs, ""]];
    let left = max;
    const total = segWidth(segs);
    for (const [t, st] of segs) {
      if (left <= 0) break;
      const cut = total > max && width(t) >= left ? fit(t + (width(t) === left ? " …" : ""), left) : t;
      for (const g of graphemes(cut)) {
        const n = gw(g);
        if (n > left || x + n > this.w || y < 0 || y >= this.h) break;
        const old = this.rows[y][x];
        this.rows[y][x] = [g, `${st} ${/addBg|delBg|hl/.exec(old[1])?.[0] ?? ""}`];
        if (n === 2) this.rows[y][x + 1] = ["", ""];
        x += n;
        left -= n;
      }
    }
    return x;
  }
  right(x1, y, segs) {
    this.put(x1 - segWidth(segs), y, segs);
  }
  fill(x, y, w, h, st = "", ch = " ") {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (this.rows[r]?.[c]) this.rows[r][c] = [ch, st];
  }
  print(theme, ascii) {
    let out = "\x1b[?1049h\x1b[?25l\x1b[H\x1b[0m\x1b[2J";
    this.rows.forEach((row, y) => {
      let last = null;
      out += `\x1b[${y + 1};1H`;
      for (const [g, st] of row) {
        if (g === "") continue;
        const s = sgr(st, theme);
        if (s !== last) out += s;
        last = s;
        out += ascii ? ({ "…": "~", "−": "-", "±": "+" }[g] ?? g) : g;
      }
    });
    out += "\x1b[0m";
    if (this.cursor) out += `\x1b[${this.cursor[1] + 1};${this.cursor[0] + 1}H\x1b[6 q\x1b[?25h`;
    return out;
  }
}
