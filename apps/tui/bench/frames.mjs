// Replays raw output saved by bench.py --save in a headless terminal and counts broken intermediate states:
// after how many reads the thread list (which never changes) or the text box border was damaged.
// Also counts the states in which the real cursor, where an input method draws its preedit, left the text box.
// "without sync" is what a terminal that ignores mode 2026 could show; "with sync" is what one that honours it shows.
import fs from "node:fs"; import pkg from "@xterm/headless";
for (const f of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(f, "utf8")); const t = new pkg.Terminal({ cols: r.cols, rows: r.rows, allowProposedApi: true, logLevel: "off" });
  const write = (s) => new Promise((d) => t.write(s, d)); let sync = false, ref, bad = 0, badSync = 0, blank = 0, astray = 0, n = 0;
  const shot = () => { const b = t.buffer.active; let s = "", rest = ""; for (let y = 0; y < r.rows; y++) { const l = b.getLine(b.viewportY + y).translateToString(true, 0, r.cols); s += l.slice(0, 24) + "\n"; rest += l; } return { s, empty: rest.trim() === "" }; };
  for (let i = 0; i < r.chunks.length; i++) {
    const b = Buffer.from(r.chunks[i], "hex"); const s = b.toString("latin1"); const on = s.lastIndexOf("\x1b[?2026h"), off = s.lastIndexOf("\x1b[?2026l"); if (on >= 0 || off >= 0) sync = on > off;
    await write(b); if (i === r.from) { let k = i; ref = shot().s; } if (i > r.from) { n++; const q = shot(); if (q.s !== ref) { bad++; if (!sync) badSync++; } if (q.empty) blank++; if (!sync && t.buffer.active.cursorY < r.rows - 3) astray++; }
  }
  console.log(JSON.stringify({ file: f.split("/").pop(), reads: n, damaged_without_sync: bad, damaged_with_sync: badSync, blank, cursor_outside_text_box: astray }));
}
