// Prints one mock screen: node screens.mjs NAME COLSxROWS [theme] [plain|nerd|ascii]
// `node screens.mjs --all` lists every combination that is part of the design.
import { Screen, THEMES, contrast, fit, md, palette, segWidth, width, wrap } from "./term.mjs";

const SYMBOLS = {
  plain: { work: "●", done: "✓", input: "?", approval: "!", woke: "◷", run: "$", fail: "✗", wait: "◌", limited: "▲", plan: "≡", read: " ", draft: "✎", off: "○", closed: "▸", open: "▾", prompt: "❯", bar: "▎", v: "│", h: "─", up: "↑", down: "↓", more: "…", branch: "" },
  nerd: { work: "\uf111", done: "\uf00c", input: "\uf128", approval: "\uf132", woke: "\uf017", run: "\uf120", fail: "\uf00d", wait: "\uf252", limited: "\uf071", plan: "\uf0ae", read: " ", draft: "\uf040", off: "\uf127", closed: "▸", open: "▾", prompt: "❯", bar: "▎", v: "│", h: "─", up: "↑", down: "↓", more: "…", branch: "\ue0a0 " },
  ascii: { work: "*", done: "+", input: "?", approval: "!", woke: "@", run: "$", fail: "x", wait: "~", limited: "^", plan: "=", read: " ", draft: "&", off: "o", closed: ">", open: "v", prompt: ">", bar: "|", v: "|", h: "-", up: "^", down: "v", more: "~", branch: "" },
};
let S = SYMBOLS.plain;

const THREADS = [
  ["work", "Golden score timer drifts after a pause", "scoreboard", "2m", "Working"],
  ["input", "Which date format for the training calendar?", "judo-club-site", "4m", "Awaiting Input"],
  ["approval", "Nightly backup check fails on proxmox after the ZFS upgrade", "homelab", "11m", "Pending Approval"],
  ["run", "Watch the restore run", "homelab", "26m", "Running command"],
  ["done", "Größere Anzeige für 日本語 names 🥋", "scoreboard", "38m", "Done"],
  ["fail", "Move member list to server rendering", "judo-club-site", "1h", "Failed"],
  ["woke", "Renew the wildcard certificate", "homelab", "1h", "Woke"],
  ["plan", "Plan the switch to ZFS mirrors", "homelab", "2h", "Plan Ready"],
  ["wait", "Add keyboard control for penalties (shido, hansoku-make)", "scoreboard", "3h", "Waiting"],
  ["limited", "Übersetzung der Vereinssatzung prüfen", "judo-club-site", "5h", "Limited"],
  ["read", "Refactor the alert rules", "homelab", "5h", ""],
  ["read", "Fix flaky test in bracket generator", "scoreboard", "8h", ""],
  ["draft", "Weight classes for U15 from a CSV file", "scoreboard", "1d", "Draft"],
  ["read", "Kontaktformular: Spam-Schutz ohne Captcha", "judo-club-site", "1d", ""],
  ["read", "Explain the difference between Osaekomi timers", "scoreboard", "2d", ""],
  ["read", "Alacritty theme for the new laptop", "No project", "3d", ""],
];
const COLOR = { work: "work", input: "need", approval: "need", run: "run", done: "done", fail: "fail", woke: "woke", plan: "need", limited: "woke", wait: "dim", draft: "dim", read: "dim" };
const LOUD = new Set(["input", "approval", "done", "fail", "woke", "plan", "limited"]);

/* ---------- transcript blocks: arrays of { s: symbol, l: left, r: right } ---------- */
const T = (w) => Math.max(10, w - 4);
const gap = { l: [] };
const para = (text, w, st = "") => wrap(md(text, st), T(w)).map((l) => ({ l }));
const user = (text, time, w) => {
  const lines = wrap([[text, "b"]], T(w) - 7);
  return lines.map((l, i) => (i ? { l } : { s: [S.prompt, "b"], l, r: [[time, "dim"]] }));
};
const bullets = (items, w) =>
  items.flatMap((t) => wrap(md(t), T(w) - 2).map((l, i) => ({ l: [[i ? "  " : "- ", "dim"], ...l] })));
const group = (text, time, dur, open, w) => {
  const r = [[`${time}  ${dur.padStart(6)}`, "dim"]];
  return { s: [open ? S.open : S.closed, "dim"], l: [[fit(text, T(w) - segWidth(r) - 2), "dim"]], r };
};
const tool = (verb, what, dur, state = "done", w = 80) => ({
  l: [
    [state === "run" ? `${S.run} ` : state === "fail" ? `${S.fail} ` : "  ", state === "done" ? "dim" : "run"],
    [verb.padEnd(8), "dim"],
    [fit(what, T(w) - 20), ""],
  ],
  r: [[dur, "dim"]],
});
const code = (lines) => lines.map((l) => ({ l: [["  ", ""], ...l] }));
const table = (rows) => {
  const cols = rows[0].map((_, i) => Math.max(...rows.map((r) => width(r[i]))));
  const line = (r, st) => ({ l: r.flatMap((c, i) => [[c + " ".repeat(cols[i] - width(c) + 3), st(i)]]) });
  return [
    line(rows[0], () => "b"),
    { l: [[S.h.repeat(cols.reduce((a, b) => a + b + 3, -3)), "faint"]] },
    ...rows.slice(1).map((r) => line(r, () => "")),
  ];
};
const changed = (files, add, del, w, latest = true) => ({
  s: ["±", "dim"],
  l: [[`Changed ${files} file${files === 1 ? "" : "s"}  `, ""], [`+${add} `, "add"], [`−${del}`, "del"]],
  r: latest ? [["^D diff", "dim"]] : undefined,
});
const divider = (text, w, st = "dim") => ({
  l: [[text, st], [` ${S.h.repeat(Math.max(0, T(w) - width(text) - 1))}`, "faint"]],
  fresh: true,
});

/** A finished turn is one line, the answer below it stays open. */
const fold = (label, time, open = false) => ({ s: [open ? S.open : S.closed, "dim"], l: [[label, "dim"]], r: [[time, "dim"]] });

function timer(w, { live = true, fresh = false } = {}) {
  const why = [
    ...code([
      [["const", "dim"], [" now = pausedAt ?? performance.now();", ""]],
      [["return", "dim"], [" Math.max(0, limit - (now - startedAt));", ""], ["  // ms", "dim"]],
    ]), gap,
    ...table([
      ["Case", "Before", "After"],
      ["Pause of 5 s", "+0.4 s", "0.0 s"],
      ["Tab in background", "+1.1 s", "0.0 s"],
      ["Golden score, 3 pauses", "+0.9 s", "0.0 s"],
    ]), gap,
  ];
  const out = [
    ...user("Add a test for the hajime / matte buttons first, then we look at the clock.", "13:41", w), gap,
    fold("Worked for 1m 20s", "13:42"), gap,
    ...para("Done. The buttons are covered in `controls.test.ts`, both by mouse and by keyboard.", w), gap,
    changed(1, 58, 0, w, false), gap,
    ...user("Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it. Leave the operator shortcuts as they are.", "14:02", w), gap,
  ];
  if (live)
    out.push(
      group("Read 6 files, ran 2 commands", "14:02", "38s", false, w), gap,
      ...para("The drift comes from `useMatchClock`. It counts ticks, and the browser sends fewer of them while the tab is in the background. I will store **when the clock started** and work out the rest from that:", w), gap,
      ...why,
      group("Changed 2 files, running 1 command", "14:04", "24s", true, w),
      tool("Edited", "src/clock/useMatchClock.ts", "0.2s", "done", w),
      tool("Edited", "src/clock/useMatchClock.test.ts", "0.3s", "done", w),
      tool("Running", "vp test run src/clock --reporter=dot", "12s", "run", w),
    );
  else
    out.push(
      ...(fresh ? [divider("New since you left, 26m ago", w, "b"), gap] : []),
      fold("Worked for 2m 31s", "14:05"), gap,
      ...para("Fixed. The drift came from `useMatchClock`: it counted ticks, and the browser sends fewer of them while the tab is in the background. It now stores **when the clock started**:", w), gap,
      ...why,
      ...para("All 41 clock tests pass, and the shortcuts are untouched.", w), gap,
      changed(2, 42, 11, w),
    );
  return out;
}
function tools(w) {
  return [
    ...user("Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it.", "14:02", w), gap,
    fold("Worked for 2m 31s", "14:05", true), gap,
    { ...group("Read 6 files, ran 2 commands", "14:02", "38s", true, w), focus: true },
    tool("Thought", "The clock may depend on requestAnimationFrame", "6.1s", "done", w),
    tool("Read", "src/clock/useMatchClock.ts", "0.1s", "done", w),
    tool("Read", "src/clock/useMatchClock.test.ts and 4 more", "0.4s", "done", w),
    tool("Ran", "vp test run src/clock", "21s", "fail", w),
    ...["FAIL  useMatchClock > keeps time over a pause", "expected 175000 to be 175412"].map((t, i) => ({
      l: [["          ", ""], [fit(t, T(w) - 12), i ? "dim" : "fail"]],
    })),
    { l: [["          ", ""], [`${S.more} 38 more lines, Enter opens them`, "dim"]] },
    tool("Ran", "git log --oneline -5 -- src/clock", "0.1s", "done", w), gap,
    ...para("The drift comes from `useMatchClock`. I will store when the clock started.", w), gap,
    group("Changed 2 files, ran 1 command", "14:04", "52s", false, w), gap,
    ...para("Fixed. All 41 clock tests pass, and the shortcuts are untouched.", w), gap,
    changed(2, 42, 11, w),
  ].map((l, i, all) => (i > 4 && i < all.findIndex((x, k) => k > 4 && x === gap) ? { ...l, focus: true } : l));
}
function backup(w) {
  return [
    ...user("The nightly backup check on proxmox fails since the ZFS upgrade. Please find the reason and repair it.", "03:12", w), gap,
    group("Read 4 files, ran 7 commands", "03:12", "2m 05s", false, w), gap,
    ...para("The check compares snapshot names, and the new ZFS version writes them with a time zone. Two snapshots are therefore reported as missing although they exist:", w), gap,
    ...bullets(["`tank/vm@auto-2026-12-28_0300_CET`", "`tank/media@auto-2026-12-28_0300_CET`"], w), gap,
    ...para("I have changed the pattern in `check-backup.sh`. To prove it I need one real run against the backup host.", w), gap,
  ];
}
function calendar(w) {
  return [
    ...user("Put the training times on the start page, sorted by day. Kinder, Jugend und Erwachsene getrennt.", "13:55", w), gap,
    group("Read 9 files, ran 1 command", "13:55", "51s", false, w), gap,
    ...para("The times are already in `content/training.json`, so the page needs no new data. The dates are written in three different ways across the site, and I would like to use one of them everywhere.", w), gap,
  ];
}

/* ---------- pieces of the screen ---------- */
const hintLine = (scr, hints, right) => {
  let x = 1;
  const limit = scr.w - (right ? segWidth(right) + 3 : 1);
  // The way out always has its place; the least useful hints go first.
  const size = ([k, t]) => width(k) + 1 + width(t) + 3;
  const total = (list) => list.reduce((n, h) => n + size(h), 1 - 3);
  const kept = [...hints];
  while (total(kept) > limit && kept.length > 1) kept.splice(kept.findLastIndex(([k]) => k !== "Esc"), 1);
  for (const h of kept) {
    scr.put(x, scr.h - 1, [[h[0], "b"], [` ${h[1]}`, "dim"]]);
    x += size(h);
  }
  if (right) scr.right(scr.w - 1, scr.h - 1, right);
};
const rule = (scr, x, y, w, left = [], right = [], full = [x, w]) => {
  scr.put(full[0], y, [[S.h.repeat(full[1]), "faint"]]);
  let l = left;
  const room = w - 4 - (right.length ? segWidth(right) + 3 : 0);
  if (segWidth(l) > room) l = [[fit(l.map(([t]) => t).join(""), room), l[0][1]]];
  if (l.length) scr.put(x, y, [[" ", ""], ...l, [" ", ""]]);
  if (right.length) scr.right(x + w, y, [[" ", ""], ...right, [" ", ""]]);
};

function threadRow(scr, x, y, w, t, { focused, open, listFocused }) {
  const [state, title, project, age, word] = t;
  const st = focused ? "hl" : "";
  if (focused) scr.fill(x, y, w, 1, "hl");
  if (focused) scr.put(x, y, [[S.bar, "focus hl"]]);
  else if (open && !listFocused) scr.put(x, y, [[S.bar, "dim"]]);
  scr.put(x + 1, y, [[S[state], `${COLOR[state]} b ${st}`]]);
  let end = x + w - 1;
  scr.right(end, y, [[age, `dim ${st}`]]);
  end -= 5;
  if (w >= 50) {
    const n = 14;
    scr.put(end - n, y, [[fit(project, n), `dim ${st}`]]);
    end -= n + 2;
  }
  if (w >= 72) {
    const n = 16;
    scr.put(end - n, y, [[word, `${COLOR[state]} ${st}`]]);
    end -= n + 2;
  }
  const quiet = state === "read" || state === "work" || state === "wait" || state === "draft" || state === "run";
  scr.put(x + 3, y, [[fit(title, end - x - 3), `${LOUD.has(state) ? "b" : quiet && !focused && !open ? "dim" : ""} ${st}`]]);
}
function list(scr, { x = 0, w, focus, at = 0, open = -1, idle }) {
  const foot = scr.h - 3;
  scr.put(x + 1, 0, [["Threads", "b"]]);
  if (w >= 40) scr.right(x + w - 1, 0, [["homelab", "dim"]]);
  rule(scr, x, 1, w);
  const room = foot - 2;
  const all = idle ? THREADS.with(0, ["read", ...THREADS[0].slice(1, 4), ""]) : THREADS;
  const shown = all.slice(0, Math.min(THREADS.length, room - 2));
  shown.forEach((t, i) => threadRow(scr, x, 2 + i, w, t, { focused: focus && i === at, open: i === open, listFocused: focus }));
  const y = 2 + shown.length;
  if (shown.length < THREADS.length) scr.put(x + 3, y, [[`${S.down} ${THREADS.length - shown.length} more`, "dim"]]);
  scr.put(x + 1, y + 1, [[`${S.closed} `, "dim"], ["2 snoozed", "dim"], [`   ${S.closed} `, "dim"], ["23 settled", "dim"]]);
  const cur = all[focus ? at : open];
  rule(scr, x, foot, w);
  if (cur)
    scr.put(x + 1, foot + 1, [[`${cur[2]}`, ""], [`  ${cur[4]}`, COLOR[cur[0]]], [w > 60 ? "  Claude Opus 5.5, High" : "", "dim"]], w - 2);
}

function main(scr, o) {
  const { x = 0, w = scr.w } = o;
  const small = scr.h < 20;
  const top = small ? 1 : 2;
  const box = o.composer?.lines ?? 1;
  const foot = scr.h - 2 - box;
  // Title line
  const needs = o.others ?? [["3 need you ", "need b"], ["^G", "dim"]];
  const nw = segWidth(needs);
  // One column for everything, centred when there is room to spare
  const cw = Math.min(w, 108);
  const cx = x + Math.floor((w - cw) / 2);
  scr.put(cx + 1, 0, [[fit(o.title, cw - nw - 5 - (w > 60 ? width(o.where) + 3 : 0)), "b"], [w > 60 ? `   ${o.where}` : "", "dim"]]);
  scr.right(cx + cw - 1, 0, needs);
  const sheet = o.sheet ? o.sheet(cw) : null;
  if (sheet && !small && !sheet.tight) sheet.lines.push(gap);
  const sh = sheet ? sheet.lines.length + 1 : 0;
  const bottom = foot - sh;
  const room = bottom - top;
  let lines = o.blocks ? o.blocks(cw) : [];
  // One empty row keeps the newest line off the rule below it.
  if (lines.length && lines.at(-1) !== gap && !small) lines.push(gap);
  let start = o.from ?? Math.max(0, lines.length - room);
  if (typeof o.from === "function") start = o.from(lines, room);
  while (o.from === undefined && lines[start] === gap) start++;
  const view = lines.slice(start, start + room);
  if (!small) rule(scr, cx, 1, cw, [], start > 0 && lines.length ? [[`${S.up} ${start + (o.above ?? 0)} lines`, "dim"]] : [], [x, w]);
  view.forEach((ln, i) => {
    const y = top + i + (o.from === undefined ? Math.max(0, room - view.length) : 0);
    if (ln.row) scr.fill(cx, y, cw, 1, "hl");
    if (ln.focus || ln.row) scr.put(cx, y, [[S.bar, "focus"]]);
    if (ln.s) scr.put(cx + 1, y, [ln.s]);
    scr.put(cx + 3, y, ln.l, cw - 4 - (ln.r ? segWidth(ln.r) + 1 : 0));
    if (ln.r) scr.right(cx + cw - 1, y, ln.r);
  });
  o.empty?.(scr, cx, cw, top, bottom);
  const below = lines.length - (lines.at(-1) === gap ? 1 : 0) - start - view.length;
  // Sheet
  if (sheet) {
    rule(scr, cx, bottom, cw, sheet.title, sheet.right ?? [], [x, w]);
    sheet.lines.forEach((ln, i) => {
      const y = bottom + 1 + i;
      if (ln.focus) {
        scr.fill(cx, y, cw, 1, "hl");
        scr.put(cx, y, [[S.bar, "focus hl"]]);
      }
      if (ln.s) scr.put(cx + 1, y, [ln.s]);
      scr.put(cx + 3, y, ln.l, cw - 4 - (ln.r ? segWidth(ln.r) + 1 : 0));
      if (ln.r) scr.right(cx + cw - 1, y, ln.r);
    });
  }
  // Status rule and the input line
  const model = w > 70 ? [["Opus 5.5, High, Full access", "dim"]] : w > 50 ? [["Opus 5.5", "dim"]] : [];
  const status = below > 0 && !sheet ? [...(o.status ?? []), [`${o.status?.length ? "   " : ""}${S.down} ${below} more${o.from?.length === 0 ? "" : ", End for latest"}`, "dim"]] : (o.status ?? []);
  rule(scr, cx, foot, cw, status, o.model ?? model, [x, w]);
  if (o.foot) {
    scr.put(cx + 1, foot + 1, o.foot, cw - 2);
    return;
  }
  const c = o.composer ?? {};
  scr.put(cx + 1, foot + 1, [[S.prompt, c.focus ? "focus b" : "faint"]]);
  (c.text ?? [[[c.placeholder ?? "Ask anything. @ files, $ skills, / commands", "dim"]]]).forEach((l, i) => scr.put(cx + 3, foot + 1 + i, l, cw - 4));
  if (c.focus) {
    const last = c.text?.at(-1);
    scr.cursor = [cx + 3 + (last ? segWidth(last) : 0), foot + (c.text?.length ?? 1)];
  }
}

const WRITE_BUSY = [["Enter", "queue"], ["^S", "steer"], ["^C^C", "stop"], ["Esc", "read"], ["^D", "diff"], ["^O", "options"], ["^J", "new line"]];
const WRITE_IDLE = [["Enter", "send"], ["Esc", "read"], ["^D", "diff"], ["^O", "options"], ["^N", "new thread"]];
const READ = [["↑↓", "move"], ["Enter", "open"], ["c", "copy"], ["s", "settle"], ["Tab", "write"], ["Esc", "threads"], ["n p", "your messages"]];
const LIST = [["↑↓", "move"], ["Enter", "open"], ["f", "filter"], ["s", "settle"], ["^Q", "quit"], ["z", "snooze"], ["^N", "new thread"], ["^G", "next"]];
const K = [["^K", "b"], [" all commands", "dim"]];
const HELP = [["?", "b"], [" all keys", "dim"]];
const working = [[`● Working 2m 14s`, "work"]];

/** Wide terminals keep the thread list at the side. */
function layout(scr, o, listOpts = {}) {
  const lw = o.noList || scr.w < 110 ? 0 : scr.w >= 160 ? 56 : 42;
  if (lw) {
    list(scr, { w: lw, focus: false, open: 0, ...listOpts });
    for (let y = 0; y < scr.h - 1; y++) scr.put(lw, y, [[S.v, "faint"]]);
  }
  const x = lw ? lw + 1 : 0;
  return { x, w: scr.w - x };
}

/* ---------- screens ---------- */
const TIMER = { title: "Golden score timer drifts after a pause", where: "scoreboard" };
const pick = (rows, at, cw) =>
  rows.map(([a, b, c, sym], i) => ({
    focus: i === at,
    s: sym && [sym[0], `${sym[1]} b ${i === at ? "hl" : ""}`],
    l: [[a, i === at ? "hl b" : ""], [b ? `  ${b}` : "", `dim ${i === at ? "hl" : ""}`]],
    r: c ? [[c, `dim ${i === at ? "hl" : ""}`]] : undefined,
  }));

const pullRequest = (w) => [
  { l: [["Open", "done b"], ["  humunkulud wants to merge t3/clock-pause into main", "dim"]], r: [["3h", "dim"]] }, gap,
  ...para("The clock counted ticks and lost time in background tabs. It now stores when it started. Fixes #398.", w), gap,
  { s: [S.open, "dim"], l: [["6 checks, ", "dim"], ["1 failed", "fail"]], r: [["4m 12s", "dim"]], focus: true },
  { l: [[`${S.fail} `, "fail"], ["e2e / kiosk display", ""], ["   Timeout after 30000 ms", "dim"]], r: [["3m 02s", "dim"]], focus: true },
  { l: [[`${S.done} `, "done"], ["check, test, build and 2 more", ""]], r: [["1m 40s", "dim"]], focus: true }, gap,
  { s: [S.closed, "dim"], l: [["3 commits", "dim"]] },
  changed(2, 42, 11, w), gap,
  { s: [S.prompt, "dim"], l: [["Lena", "b"], ["  useMatchClock.ts, line 22", "dim"]], r: [["1h", "dim"]] },
  ...para("Was passiert, wenn die Pause genau bei 0 ms beginnt?", w),
  { l: [[`${S.closed} 2 replies, open`, "dim"]] },
];

function drawDiff(scr, review = false) {
  const wide = scr.w >= 160;
  let x = 0;
  let w = scr.w;
  if (wide) {
    list(scr, { w: 38, open: 0, idle: true });
    for (let y = 0; y < scr.h - 1; y++) scr.put(38, y, [[S.v, "faint"]]);
    main(scr, {
      ...(review
        ? { title: "Pull request", where: "scoreboard", blocks: (cw) => pullRequest(cw).map((l) => ({ ...l, focus: false })), from: () => 0, model: [], composer: { placeholder: "Tab to comment" } }
        : { ...TIMER, blocks: (cw) => timer(cw, { live: false }) }),
      x: 39, w: 74, status: [], others: [["", ""]],
    });
    for (let y = 0; y < scr.h - 1; y++) scr.put(113, y, [[S.v, "faint"]]);
    x = 114;
    w = scr.w - x;
  }
  scr.put(x + 1, 0, [[review ? "#412 Keep the time over a pause" : "Turn changes", "b"], ...(w > 70 ? [["   2 files ", "dim"], ["+42 ", "add"], ["−11", "del"]] : [])]);
  scr.right(x + w - 1, 0, [["3 need you ", "need b"], ["^G", "dim"]]);
  rule(scr, x, 1, w);
  const file = (name, add, del, open) => ({ s: [open ? S.open : S.closed, "dim"], l: [[fit(name, w - 18), "b"]], r: [[`+${add} `, "add"], [`−${del}`, "del"]] });
  const L = [
    file("src/clock/useMatchClock.ts", 14, 11, true),
    ["@", "export function useMatchClock(limit: number)"],
    [" ", 18, "  const [pausedAt, setPausedAt] = useState<number | null>(null);"],
    [" ", 19, "  const [startedAt, setStartedAt] = useState(() => performance.now());"],
    ["-", 20, "  const [ticks, setTicks] = useState(0);"],
    ["-", 21, "  const left = limit - ticks * TICK_MS;"],
    ["+", 20, "  const now = pausedAt ?? performance.now();"],
    ["+", 21, "  // Ticks stop in background tabs. The start time does not."],
    ["+", 22, "  const left = Math.max(0, limit - (now - startedAt));"],
    ...(review
      ? [
          { c: [["You, not submitted yet", "woke"]] },
          { c: [["Bitte `null` und `0` unterscheiden, a pause at 0 ms is possible.", ""]] },
        ]
      : []),
    [" ", 23, ""],
    [" ", 24, "  const matte = useCallback(() => setPausedAt(performance.now()), []);"],
    ["@", "const hajime = useCallback(() => {"],
    ["-", 31, "    setPausedAt(null);"],
    ["+", 31, "    setStartedAt((s) => s + (performance.now() - (pausedAt ?? 0)));"],
    ["+", 32, "    setPausedAt(null);"],
    [" ", 33, "  }, [pausedAt]);"],
    null,
    file("src/clock/useMatchClock.test.ts", 28, 0, scr.h > 30),
    ...(scr.h > 30
      ? [
          ["@", 'describe("useMatchClock", () => {'],
          ["+", 52, '  it("keeps time over a pause", () => {'],
          ["+", 53, "    const clock = renderHook(() => useMatchClock(180_000));"],
          ["+", 54, "    advance(5_000);"],
          ["+", 55, "    clock.result.current.matte();"],
          ["+", 56, "    advance(60_000); // 給水タイム, the break does not count"],
          ["+", 57, "    clock.result.current.hajime();"],
          ["+", 58, "    expect(clock.result.current.left).toBe(175_000);"],
          ["+", 59, "  });"],
        ]
      : []),
  ];
  const sheet = review && [
    { l: [["1", "b"], ["  Comment", ""]] },
    { l: [["2", "b"], ["  Approve", ""]] },
    { l: [["3", "b"], ["  Request changes", ""]] },
    gap,
  ];
  const room = scr.h - 5 - (sheet ? sheet.length + 1 : 0);
  const at = 6;
  L.slice(0, room).forEach((ln, i) => {
    const y = 2 + i;
    if (!ln) return;
    if (ln.c) {
      scr.put(x + 6, y, [[S.v, "dim"]]);
      scr.put(x + 8, y, ln.c, w - 10);
      return;
    }
    if (!Array.isArray(ln)) {
      scr.put(x + 1, y, [ln.s]);
      scr.put(x + 3, y, ln.l);
      scr.right(x + w - 1, y, ln.r);
      return;
    }
    if (ln[0] === "@") return scr.put(x + 8, y, [[fit(ln[1], w - 10), "dim i"]]);
    const [k, n, text] = ln;
    const bg = k === "+" ? "addBg" : k === "-" ? "delBg" : "";
    if (bg) scr.fill(x + 6, y, w - 7, 1, bg);
    scr.put(x + 1, y, [[String(n).padStart(4), "dim"]]);
    scr.put(x + 6, y, [[k, `${k === "+" ? "add" : k === "-" ? "del" : "dim"} ${bg}`]]);
    scr.put(x + 8, y, [[fit(text, w - 10), bg]]);
    if (i === at) scr.put(x, y, [[S.bar, "focus"]]);
  });
  const y = scr.h - 3;
  rule(scr, x, y, w, [[review ? "1 comment goes with it" : "File 1 of 2", "dim"]]);
  if (sheet) {
    rule(scr, x, 2 + room, w, [["Submit review", "b"]]);
    sheet.forEach((ln, i) => scr.put(x + 3, 3 + room + i, ln.l));
  }
  scr.put(x + 1, y + 1, [[S.prompt, "faint"]]);
  scr.put(x + 3, y + 1, [[review ? "Tab to add a summary" : "i to comment on this line", "dim"]]);
  hintLine(
    scr,
    review
      ? [["1 2 3", "submit as"], ["Tab", "write a summary"], ["Esc", "back to the changes"]]
      : [["↑↓", "line"], ["n p", "file"], ["i", "comment"], ["Esc", "back"], ["Enter", "close file"], ["o", "other changes"]],
    HELP,
  );
}

/** The shell gets every key but ^T, so the line under the title is in the accent colour while it has them. */
function drawTerminal(scr, typing) {
  const wide = scr.w >= 160;
  let x = 0;
  let w = scr.w;
  if (wide) {
    list(scr, { w: 38, open: 0 });
    for (let y = 0; y < scr.h - 1; y++) scr.put(38, y, [[S.v, "faint"]]);
    main(scr, { ...TIMER, x: 39, w: 74, blocks: (cw) => timer(cw), status: [[`${S.work} Working 2m 14s`, "work"]], others: [["", ""]] });
    for (let y = 0; y < scr.h - 1; y++) scr.put(113, y, [[S.v, "faint"]]);
    x = 114;
    w = scr.w - x;
  }
  scr.put(x + 1, 0, [["Terminal 1 of 2", "b"], ["   scoreboard, main", "dim"]]);
  scr.right(x + w - 1, 0, [["3 need you", "need b"], [typing ? "" : " ^G", "dim"]]);
  scr.put(x, 1, [[(typing ? (S.h === "-" ? "=" : "━") : S.h).repeat(w), typing ? "focus" : "faint"]]);
  if (!typing) scr.right(x + w, 1, [[` ${S.up} 212 lines `, "dim"]]);
  const p = [["~/Projects/scoreboard", "done"], [" main ", "need"], ["❯ ", "b"]];
  const out = [
    [...p, ["vp test run src/clock", ""]], [],
    [[" RUN ", "work b"], [" v4.1.0 ~/Projects/scoreboard", "dim"]], [],
    [[" ✓ ", "done"], ["src/clock/controls.test.ts ", ""], ["(12 tests)", "dim"], [" 84ms", "done"]],
    [[" ✓ ", "done"], ["src/clock/useMatchClock.test.ts ", ""], ["(41 tests)", "dim"], [" 312ms", "done"]], [],
    [[" Test Files  ", "dim"], ["2 passed", "done b"], [" (2)", "dim"]],
    [["      Tests  ", "dim"], ["53 passed", "done b"], [" (53)", "dim"]],
    [["   Duration  ", "dim"], ["1.31s", ""]], [],
    [...p, ["git status --short", ""]],
    [[" M", "fail"], [" src/clock/useMatchClock.ts", ""]], [[" M", "fail"], [" src/clock/useMatchClock.test.ts", ""]],
    [...p, ["", ""]],
  ];
  const at = 11;
  if (out.length > scr.h - 3) out.splice(0, out.length - (scr.h - 3));
  out.forEach((l, i) => {
    scr.put(x, 2 + i, l, w);
    if (!typing && i === at) {
      scr.fill(x, 2 + i, w, 1, "hl");
      scr.put(x, 2 + i, l, w);
    }
  });
  if (typing) {
    scr.cursor = [x + segWidth(p), 1 + out.length];
    hintLine(scr, [["^T", "leave the shell"]], [["all other keys go to the shell", "dim"]]);
  } else hintLine(scr, [["Esc", "back"], ["Enter", "type in it"], ["PgUp", "scroll"], ["c", "copy"], ["n p", "other terminal"], ["x", "close"], ["t", "send ^T"]], HELP);
}

export const SCREENS = {
  // Following a turn while the next message is being written.
  thread(scr) {
    const a = layout(scr, {});
    const long = scr.w > 100;
    const typed = long
      ? [[["Zeig die Restzeit im Golden Score auch auf dem großen Display.", ""]], [["Use the same font size as the main clock, and check it at 1280x720.", ""]]]
      : [[["Zeig die Restzeit auch auf dem großen Display", ""]]];
    const queued = (w) => [gap, ...user("Danach bitte auch prüfen, ob die Shido-Anzeige nach dem Seitenwechsel stimmt.", "queued", w).map((l) => ({ ...l, l: l.l.map(([t]) => [t, "dim"]), s: l.s && [S.prompt, "dim"] }))];
    main(scr, { ...TIMER, ...a, blocks: (w) => [...timer(w), ...(scr.h >= 40 ? queued(w) : [])], status: working.map(([t, s]) => [t.replace("●", S.work), s]), composer: { focus: true, text: typed, lines: typed.length } });
    hintLine(scr, WRITE_BUSY, scr.w >= 80 ? K : null);
  },
  // Opened after being away: starts at the first unread line, nothing is running.
  reading(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, {
      ...a, ...TIMER,
      blocks: (w) => {
        const b = timer(w, { live: false, fresh: true });
        const i = b.findIndex((l) => l.fresh);
        for (let j = i + 4; b[j] !== gap; j++) b[j] = { ...b[j], focus: true };
        return b;
      },
      from: (l, room) => Math.min(l.findIndex((b) => b.fresh), Math.max(0, l.length - room)),
      status: [],
    });
    hintLine(scr, READ, HELP);
  },
  // The rarer things a conversation can hold.
  blocks(scr) {
    const a = layout(scr, {}, { open: 5 });
    main(scr, {
      ...a, title: "Move member list to server rendering", where: "judo-club-site", status: [["Find", "b"], ["  2 of 7", "dim"]], model: [],
      composer: { focus: true, text: [[["member", ""]]] },
      blocks: (w) => [
        ...user("Move the member list to server rendering. Split the work if that is faster.", "10:20", w), gap,
        { s: [S.closed, "dim"], l: [["Tasks 2 of 4  ", ""], ["Update the two pages that use the list", "dim"]], r: [["10:21        ", "dim"]] }, gap,
        { s: [S.open, "dim"], l: [["3 subagents, 1 working", "dim"]], r: [["10:22  4m 10s", "dim"]] },
        { l: [[`${S.work} `, "work"], ["Rewrite the loader       ", ""], ["Claude Sonnet 5.5", "dim"]], r: [["4m 10s", "dim"]] },
        { l: [[`${S.done} `, "done"], ["Check the search field   ", ""], ["Claude Haiku 5.5", "dim"]], r: [["1m 02s", "dim"]] },
        { l: [[`${S.fail} `, "fail"], ["Measure the page weight  ", ""], ["GPT-6 Luna  usage limit reached", "dim"]], r: [["8s", "dim"]] }, gap,
        ...para("The loader now reads all `members` in one query. Ein Mitglied ohne Verein bekommt „ohne Verein“ statt einer leeren Zelle.", w), gap,
        { s: [S.fail, "fail b"], l: [["The agent stopped: the connection to Claude was lost.", "fail"]], r: [["10:31", "dim"]] },
        { l: [["Nothing is lost. Send a message to continue.", "dim"]] }, gap,
        divider("Context compacted", w), gap,
        ...user("Weiter bitte.", "10:44", w), gap,
        group("Thinking", "10:44", "9s", true, w),
        ...para("The member type has two optional fields that the table does not handle yet, so I look at those first.", w, "dim i"),
      ],
    });
    hintLine(scr, [["Enter", "older"], ["↑↓", "older, newer"], ["Esc", "back"], ["Tab", "read from here"]], K);
  },
  list(scr) {
    if (scr.w < 110) list(scr, { w: scr.w, focus: true, at: 1 });
    else {
      const a = layout(scr, {}, { focus: true, at: 1, open: 0 });
      main(scr, { ...TIMER, ...a, blocks: (w) => timer(w), status: [[`${S.work} Working 2m 14s`, "work"]] });
    }
    hintLine(scr, LIST, HELP);
  },
  approval(scr) {
    const a = layout(scr, {}, { open: 2 });
    main(scr, {
      ...a, title: THREADS[2][1], where: "homelab", blocks: backup, others: [["2 need you ", "need b"], ["^G", "dim"]],
      status: [["Waiting for you, 11m", "need"]], model: a.w > 70 ? [["Opus 5.5, High, Supervised", "dim"]] : [],
      composer: { placeholder: "Tab to decline and say what to do instead" },
      sheet: (w) => ({
        title: [[`${S.approval} Pending Approval`, "need b"], ["  Run a command", ""]],
        lines: [
          ...wrap([["ssh backup 'zfs list -H -t snapshot -o name tank | ./check-backup.sh --since 2026-12-27 --strict'", "b"]], T(w)).map((l, i) => ({ l, s: i ? undefined : [S.run, "dim"] })),
          { l: [["in ~/homelab, on proxmox", "dim"]] }, gap,
          { l: [["y", "b"], ["  Approve", ""]] },
          { l: [["a", "b"], ["  Always allow this session", ""]] },
          { l: [["n", "b"], ["  Decline", ""]] },
        ],
      }),
    });
    hintLine(scr, [["y a n", "answer"], ["Tab", "write instead"], ["^C^C", "stop"], ["Esc", "read"]], HELP);
  },
  question(scr) {
    const a = layout(scr, {}, { open: 1 });
    main(scr, {
      ...a, title: THREADS[1][1], where: "judo-club-site", blocks: calendar, others: [["2 need you ", "need b"], ["^G", "dim"]],
      status: [["Waiting for you, 4m", "need"]], composer: { placeholder: "Tab to type your answer" },
      sheet: (w) => ({
        title: [[`${S.input} Awaiting Input`, "need b"], ["  1 of 2", "dim"]],
        lines: [
          ...wrap([["Which date format should the training calendar use?", "b"]], T(w)).map((l) => ({ l })),
          gap,
          { l: [["1", "b"], ["  Mo, 12.01.2026     ", ""], ["the usual form in German", "dim"]] },
          { l: [["2", "b"], ["  2026-01-12         ", ""], ["sorts well, unusual for parents", "dim"]] },
          { l: [["3", "b"], ["  Montag, 12. Januar ", ""], ["friendly, but long on phones", "dim"]] },
        ],
      }),
    });
    hintLine(scr, [["1 2 3", "answer"], ["Tab", "type an answer"], ["^C^C", "stop"], ["Esc", "read"]], HELP);
  },
  tools(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, { ...a, ...TIMER, blocks: tools, from: (l, room) => (l.length > room ? 3 : 0), status: [] });
    hintLine(scr, [["↑↓", "move"], ["Enter", "close"], ["c", "copy"], ["Tab", "write"], ["Esc", "threads"], ["a", "open all"]], HELP);
  },
  options(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, {
      ...a, ...TIMER, blocks: (w) => timer(w, { live: false }), status: [], model: [["11 of 11", "dim"]],
      composer: { focus: true, placeholder: "Type to filter: sonnet, low, supervised, plan" },
      sheet: (w) => ({
        title: [["Options for this thread", "b"]],
        tight: scr.h < 30,
        lines: [
          ["Model", "Claude Opus 5.5", 1], ["", "Claude Sonnet 5.5"], ["", "Claude Haiku 5.5"], ["", "GPT-6.1 Sol", 0, "starts in a new thread"],
          ["Reasoning effort", "Medium"], ["", "High", 1], ["", "Extra High"],
          ["Permissions", "Supervised"], ["", "Full access", 1],
          ["Mode", "Build", 1], ["", "Plan"],
        ].map(([g, v, on, note], i) => ({
          focus: i === 1,
          l: [[g.padEnd(18), `dim ${i === 1 ? "hl" : ""}`], [on ? `${S.done} ` : "  ", `b ${i === 1 ? "hl" : ""}`], [v, `${on ? "b" : ""} ${i === 1 ? "hl" : ""}`]],
          r: note ? [[note, "dim"]] : undefined,
        })),
      }),
    });
    hintLine(scr, [["Enter", "choose"], ["↑↓", "move"], ["Esc", "back"]], K);
  },
  palette(scr) {
    const a = layout(scr, {});
    const rows = [
      ["Settle thread", "", "s"],
      ["Watch the restore run", "homelab", "26m", [S.run, "run"]], ["Snooze thread", "", "z"], ["Show the diff", "", "^D"],
      ["Edit from here", "goes back to an earlier message", "e"],
      ["Set theme", "follows the terminal"], ["Send the first queued message now", "", "^S"], ["Sort threads", ""],
    ];
    main(scr, {
      ...a, ...TIMER, blocks: (w) => timer(w), status: [], model: [["8 of 94", "dim"]],
      composer: { focus: true, text: [[["se", ""]]] },
      sheet: (w) => ({ title: [["Threads and commands", "b"]], lines: pick(rows, 0, w) }),
    });
    hintLine(scr, [["Enter", "run"], ["↑↓", "move"], ["Esc", "back"]], [["the keys on the right are the short way", "dim"]]);
  },
  diff: (scr) => drawDiff(scr),
  review: (scr) => drawDiff(scr, true),
  // Tab from an approval: the words now decline it.
  redirect(scr) {
    const a = layout(scr, {}, { open: 2 });
    const typed = wrap([["Not on the backup host. Test it with the copy in ~/homelab/test first.", ""]], a.w - 4);
    main(scr, {
      ...a, title: THREADS[2][1], where: "homelab", blocks: backup, others: [["2 need you ", "need b"], ["^G", "dim"]],
      status: [[scr.w < 70 ? "Enter declines and sends" : "Enter declines this and sends your message", "need"]], model: [],
      composer: { focus: true, text: typed, lines: typed.length },
      sheet: (w) => ({
        title: [[`${S.approval} Pending Approval`, "need b"], ["  Run a command", ""]],
        lines: [
          ...wrap([["ssh backup 'zfs list -H -t snapshot -o name tank | ./check-backup.sh --since 2026-12-27 --strict'", "dim"]], T(w)).map((l, i) => ({ l, s: i ? undefined : [S.run, "dim"] })),
        ],
      }),
    });
    hintLine(scr, [["Enter", "decline and send"], ["^S", "queue"], ["Tab", "back to the request"]], K);
  },
  // After Stop: the queue waits, one message is in doubt.
  held(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, {
      ...a, ...TIMER, status: [["Stopped. 2 queued messages wait", "woke"]],
      blocks: (w) => [
        ...timer(w, { live: false }).slice(0, -2), gap,
        ...user("Zeig die Restzeit auch auf dem großen Display.", "", w).map((l, i) => (i ? l : { ...l, r: [["not confirmed", "woke"]] })),
        { l: [[fit("homelab did not answer. Sending again cannot send it twice.", T(w)), "dim"]] }, gap,
        ...user("Danach bitte die Shido-Anzeige prüfen.", "queued", w).map((l) => ({ ...l, s: [S.prompt, "dim"], l: l.l.map(([t]) => [t, "dim"]), row: true })),
        ...user("Then update the changelog.", "queued", w).map((l) => ({ ...l, s: [S.prompt, "dim"], l: l.l.map(([t]) => [t, "dim"]) })),
      ],
      composer: { placeholder: "A new message starts the queue again too" },
    });
    hintLine(scr, [["^R", "resume"], ["Enter", "send now"], ["e", "edit"], ["x", "remove"], ["Tab", "write"], ["Esc", "threads"]], HELP);
  },
  terminal: (scr) => drawTerminal(scr, true),
  "terminal-reading": (scr) => drawTerminal(scr, false),
  prs(scr) {
    const a = layout(scr, {}, { idle: true });
    const rows = [
      ["approval", "Review: member export as CSV", "judo-club-site", "#88", "2h", "Lena asks for your review, checks passed"],
      ["fail", "Keep the time over a pause", "scoreboard", "#412", "3h", "1 of 6 checks failed"],
      ["work", "Weight classes for U15", "scoreboard", "#409", "5h", "checks running"],
      ["done", "Größere Anzeige für 日本語 names", "scoreboard", "#407", "1d", "ready to merge"],
      ["draft", "Zertifikate automatisch erneuern", "homelab", "#31", "3d", "draft"],
      ["wait", "Bump vite from 8.1 to 8.2", "judo-club-site", "#87", "4d", "waits for a review"],
    ];
    main(scr, {
      ...a, title: "Pull requests", where: scr.w > 70 ? "open, all projects" : "", from: () => 0, status: [["6 of 6", "dim"]], model: [],
      blocks: (w) =>
        rows.map(([st, title, project, n, age], i) => ({
          row: i === 1, s: [S[st], `${COLOR[st]} b`],
          l: [[fit(title, w - 34).padEnd(w - 33 - (width(title) - title.length)), i < 2 || st === "done" ? "b" : "dim"]],
          r: [[project.padEnd(16), "dim"], [n.padStart(5), "dim"], [age.padStart(5), "dim"]],
        })),
      foot: [["1 of 6 checks failed", "fail"], ["   humunkulud, branch t3/clock-pause", "dim"]],
    });
    hintLine(scr, [["↑↓", "move"], ["Enter", "open"], ["f", "filter"], ["m", "actions"], ["o", "other views"], ["Esc", "back"]], HELP);
  },
  pr(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, {
      ...a, title: "#412 Keep the time over a pause", where: "scoreboard", from: () => 0, status: [["1 comment not submitted", "woke"]], model: [],
      composer: { placeholder: "Tab to comment" },
      blocks: pullRequest,
    });
    hintLine(scr, [["↑↓", "move"], ["Enter", "close"], ["^D", "changes"], ["m", "review, merge"], ["b", "browser"], ["Esc", "back"]], HELP);
  },
  settings(scr) {
    const a = layout(scr, {}, { idle: true });
    const rows = [
      ["Threads"],
      ["Permissions for new threads", "Supervised", 1], ["Settle after", "7 days"], ["Settle when the pull request merges", "on"], ["Workspace for new threads", "New worktree", 1],
      ["Conversation"],
      ["While the agent works, Enter", "queues"], ["Open tool calls", "only while they run"],
      ["Appearance"],
      ["Light or dark", "like the terminal"], ["Symbols", "Nerd Font", 1], ["Colours", "from the terminal"],
      ["Notifications"],
      ["When a thread needs you", "bell and title"], ["When a thread is done", "title"],
    ];
    main(scr, {
      ...a, title: "Settings", where: scr.w > 70 ? "homelab" : "", from: () => 0, status: [["1 of 128", "dim"]], model: [],
      blocks: () =>
        rows.flatMap(([name, value, own], i) =>
          value
            ? [{ row: i === 1, l: [[name, ""]], r: [[value, own ? "b" : "dim"]] }]
            : [...(i ? [gap] : []), { l: [[name, "dim"]] }],
        ),
      foot: [["Supervised", "b"], [" asks before commands and file changes.", ""], ["  Default: Full access", "dim"]],
    });
    hintLine(scr, [["Enter", "change"], ["f", "filter"], ["x", "back to default"], ["o", "applies to"], ["Esc", "back"]], HELP);
  },
  files(scr) {
    const a = layout(scr, {}, { idle: true });
    const rows = [
      ["src/clock/useMatchClock.ts", "changed", 1], ["src/clock/useMatchClock.test.ts", "changed", 1], ["src/clock/clockContext.tsx", ""],
      ["docs/Kampfregeln Übersicht (日本語).md", ""], ["src/clock/", "14 files"], ["src/screens/operator/clock/", "3 files"],
    ];
    main(scr, {
      ...a, ...TIMER, blocks: (w) => timer(w, { live: false }), status: [], model: [["6 of 412", "dim"]],
      composer: { focus: true, text: [[["clock", ""]]] },
      sheet: (w) => ({ title: [["Files", "b"], ["  scoreboard, main", "dim"]], lines: pick(rows.map(([n, note, ch]) => [n, "", note, ch && ["±", "dim"]]), 0, w) }),
    });
    hintLine(scr, [["Enter", "open"], ["Tab", "search inside files"], ["Esc", "back"]], K);
  },
  file(scr) {
    const a = layout(scr, {}, { idle: true });
    const lines = [
      "import { useCallback, useState } from \"react\";", "", "/** Rest time in ms. 残り時間, never below 0. */", "export function useMatchClock(limit: number) {",
      "  const [pausedAt, setPausedAt] = useState<number | null>(null);", "  const [startedAt, setStartedAt] = useState(() => performance.now());",
      "  const now = pausedAt ?? performance.now();", "  // Ticks stop in background tabs. The start time does not.", "  const left = Math.max(0, limit - (now - startedAt));", "",
      "  const matte = useCallback(() => setPausedAt(performance.now()), []);", "  const hajime = useCallback(() => {",
      "    setStartedAt((s) => s + (performance.now() - (pausedAt ?? 0)));", "    setPausedAt(null);", "  }, [pausedAt]);", "", "  return { left, matte, hajime };", "}",
    ];
    main(scr, {
      ...a, title: "useMatchClock.ts", where: "scoreboard, src/clock", from: () => 0, status: [["Line 7 of 18", "dim"]], model: [["changed in this thread", "dim"]],
      composer: { placeholder: "i to comment on this line" },
      blocks: (w) => lines.map((t, i) => ({ focus: i === 6, l: [[`${String(i + 1).padStart(3)}  `, "dim"], [fit(t, T(w) - 6), /^\s*(\/\/|\/\*)/.test(t) ? "dim" : ""]] })),
    });
    hintLine(scr, [["↑↓", "line"], ["i", "comment"], ["c", "copy"], ["e", "edit"], ["^D", "changes"], ["Esc", "back"]], HELP);
  },
  help(scr) {
    const a = layout(scr, {}, { idle: true });
    const cols = [
      [["Everywhere", ""], ["^G", "next that needs you"], ["^K", "threads and commands"], ["^N", "new thread"], ["^D", "diff"], ["^O", "model and options"], ["^F", "find"], ["^C^C", "stop the agent"], ["^Q", "quit, agents go on"]],
      [["Reading", ""], ["↑↓", "move (also j k)"], ["Enter", "open or close"], ["n p", "your messages"], ["g G", "start, latest"], ["c", "copy"], ["a", "open all tool calls"], ["e", "edit from here"], ["s z", "settle, snooze"]],
    ];
    main(scr, {
      ...a, ...TIMER, blocks: (w) => timer(w, { live: false }), status: [["^ means Ctrl", "dim"]], model: [],
      composer: { placeholder: "See the cursor: letters are text. No cursor: letters are commands." },
      sheet: (w) => ({
        title: [["Keys", "b"]],
        tight: scr.h < 30,
        lines: cols[0].map((_, i) => ({
          l: cols.flatMap((c) => (i ? [[c[i][0].padEnd(8), "b"], [c[i][1].padEnd(28), ""]] : [[c[0][0].padEnd(36), "dim"]])),
        })),
      }),
    });
    hintLine(scr, [["Esc", "back"], ["^K", "find any command by name"]]);
  },
  empty(scr) {
    main(scr, {
      title: "New thread", where: "", others: [["", ""]],
      empty: (s, x, w, top, bottom) => {
        const y = top + Math.max(1, Math.floor((bottom - top - 9) / 2));
        const cx = x + 3;
        s.put(cx, y, [["What should the agent do?", "b"]]);
        s.put(cx, y + 1, [["Connected to homelab. There are no threads yet.", "dim"]]);
        [["Project", "scoreboard", "the folder you started in"], ["Workspace", "Current checkout", "main"], ["Model", "Claude Opus 5.5", "High"], ["Permissions", "Full access", "runs commands without asking"]].forEach(([k, v, n], i) => {
          s.put(cx, y + 3 + i, [[k.padEnd(14), "dim"], [v.padEnd(20), ""], [fit(n, w - 42), "dim"]]);
        });
        s.put(cx, y + 8, [["^O", "b"], [" changes any of these", "dim"]]);
      },
      composer: { focus: true }, model: [],
    });
    hintLine(scr, [["Enter", "start"], ["^J", "new line"], ["^O", "options"], ["^Q", "quit"]], K);
  },
  offline(scr) {
    const a = layout(scr, {}, { idle: true });
    main(scr, {
      ...a, ...TIMER, others: [["offline", "woke b"]],
      blocks: (w) => [
        ...timer(w, { live: false }), gap,
        ...user("Zeig die Restzeit auch auf dem großen Display.", "", w).map((l) => ({ ...l, s: [S.prompt, "dim"], r: [["not sent yet", "woke"]] })),
      ],
      status: [[`${S.off} Reconnecting to homelab, next try in 8s`, "woke"]], model: a.w > 70 ? [["last contact 14:32", "dim"]] : [],
      composer: { focus: true, placeholder: "Keep writing. Messages are sent when homelab is back." },
    });
    hintLine(scr, [["Enter", "send later"], ["^R", "try now"], ["Esc", "read"]], K);
  },
};

const SIZES = ["80x24", "120x40", "200x50"];
export const ALL = [
  ...["thread", "list", "approval", "question", "reading", "tools", "options", "palette", "diff"].flatMap((n) => SIZES.map((s) => [n, s, "dark", "plain"])),
  ...["help", "empty", "offline"].map((n) => [n, "80x24", "dark", "plain"]),
  ...["redirect", "held", "terminal", "terminal-reading", "prs", "pr", "review", "settings", "files", "file"].flatMap((n) => ["80x24", "120x40"].map((s) => [n, s, "dark", "plain"])),
  ...["terminal", "review"].map((n) => [n, "200x50", "dark", "plain"]),
  ...["redirect", "terminal", "review", "settings", "files"].map((n) => [n, "60x15", "dark", "plain"]),
  ["blocks", "80x24", "dark", "plain"], ["blocks", "120x40", "dark", "plain"],
  ["thread", "60x15", "dark", "plain"], ["list", "60x15", "dark", "plain"], ["approval", "60x15", "dark", "plain"],
  ["reading", "120x40", "light", "plain"], ["list", "80x24", "light", "plain"], ["diff", "80x24", "light", "plain"],
  ["thread", "120x40", "nordic", "nerd"], ["list", "80x24", "nordic", "nerd"], ["diff", "80x24", "nordic", "nerd"],
  ["list", "80x24", "ansi16", "plain"], ["thread", "120x40", "ansi16", "plain"], ["diff", "80x24", "ansi16", "plain"],
  ["list", "80x24", "mono", "ascii"], ["thread", "120x40", "mono", "plain"], ["approval", "80x24", "mono", "ascii"],
];

const [name, size = "80x24", theme = "dark", sym = "plain"] = process.argv.slice(2);
if (name === "--all") for (const a of ALL) console.log(a.join(" "));
else if (name === "--contrast") {
  for (const [t, c] of Object.entries(THEMES)) {
    if (!c.bg) continue;
    const p = palette(c);
    console.log(t, Object.entries(p).filter(([k]) => !/Bg|bg|hl/.test(k)).map(([k, v]) => `${k} ${v} ${contrast(v, c.bg).toFixed(1)}`).join("  "));
  }
} else if (SCREENS[name]) {
  S = SYMBOLS[sym];
  const [w, h] = size.split("x").map(Number);
  const scr = new Screen(w, h);
  SCREENS[name](scr);
  process.stdout.write(scr.print(theme, sym === "ascii"));
} else {
  console.error(`usage: node screens.mjs ${Object.keys(SCREENS).join("|")} COLSxROWS [${Object.keys(THEMES).join("|")}] [plain|nerd|ascii]`);
  process.exitCode = 1;
}
