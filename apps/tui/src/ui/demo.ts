// oxlint-disable effecttsgo/node-builtin-import -- a plain script
/**
 * Shows the drawing layer in a real terminal: `node demo.ts` or `bun demo.ts`.
 * Arrows, wheel or click move the mark, Tab swaps the page, `n` Nerd Font, Space starts and stops the stream, `q` ends.
 */
import * as NodeFS from "node:fs";

import { openTerminal } from "../term/terminal.ts";
import { icon, type SymbolName } from "./icons.ts";
import { imageCells } from "./image/images.ts";
import { createRenderer } from "./renderer.ts";
import { INKS } from "./screen/style.ts";
import { createDiff, fileLine, underDiff } from "./text/diff.ts";
import { createMarkdown, createText } from "./text/markdown.ts";
import type { Block, Span, Style, Surface } from "./types.ts";

const THREADS: ReadonlyArray<
  readonly [SymbolName | null, title: string, project: string, age: string, state: string]
> = [
  ["working", "Golden score timer drifts after a pause", "scoreboard", "2m", "Working"],
  [
    "input",
    "Which date format for the training calendar?",
    "judo-club-site",
    "4m",
    "Awaiting Input",
  ],
  [
    "approval",
    "Nightly backup check fails on proxmox after the ZFS upgrade",
    "homelab",
    "11m",
    "Pending Approval",
  ],
  ["running", "Watch the restore run", "homelab", "26m", "Running command"],
  ["done", "Größere Anzeige für 日本語 names 🥋", "scoreboard", "38m", "Done"],
  ["failed", "Move member list to server rendering", "judo-club-site", "1h", "Failed"],
  ["woke", "Renew the wildcard certificate", "homelab", "1h", "Woke"],
  ["plan", "Plan the switch to ZFS mirrors", "homelab", "2h", "Plan Ready"],
  [
    "waiting",
    "Add keyboard control for penalties (shido, hansoku-make)",
    "scoreboard",
    "3h",
    "Waiting",
  ],
  ["limited", "Übersetzung der Vereinssatzung prüfen", "judo-club-site", "5h", "Limited"],
  [null, "Refactor the alert rules", "homelab", "5h", ""],
  [null, "Fix flaky test in bracket generator", "scoreboard", "8h", ""],
  ["draft", "Weight classes for U15 from a CSV file", "scoreboard", "1d", "Draft"],
  [null, "Kontaktformular: Spam-Schutz ohne Captcha", "judo-club-site", "1d", ""],
  [null, "Explain the difference between Osaekomi timers", "scoreboard", "2d", ""],
  [null, "Alacritty theme for the new laptop", "No project", "3d", ""],
];
const LOUD: ReadonlySet<SymbolName | null> = new Set([
  "input",
  "approval",
  "done",
  "failed",
  "woke",
  "plan",
  "limited",
]);
const QUIET: Style = { ink: "quiet" };

const terminal = openTerminal();
const renderer = createRenderer(terminal, {
  onSelect: (text) => {
    copied = text;
    void terminal.copy(text);
    renderer.request("input");
  },
});
let copied = "";
let marked = Number(process.env.DEMO_MARK ?? 1);
const PAGES = {
  list: drawList,
  styles: drawStyles,
  conversation: drawConversation,
  image: drawImage,
  diff: drawDiff,
};
type Page = keyof typeof PAGES;
const names = Object.keys(PAGES) as Array<Page>;
let page: Page = names.find((name) => name === process.env.DEMO_PAGE) ?? "list";
let nerd = false;
let streamed = "";
let stream: ReturnType<typeof setInterval> | null = null;

const move = (by: number) => {
  marked = Math.max(0, Math.min(THREADS.length - 1, marked + by));
  renderer.request("input");
};

function drawList(surface: Surface): void {
  const { width, height } = surface;
  surface.line(0, {
    spans: [{ text: " Threads", style: { bold: true } }],
    right: [{ text: "homelab", style: QUIET }],
  });
  surface.rule(1);
  surface.hit({ x: 0, y: 2, width, height: height - 5 }, (event) => {
    if (event.action === "wheel-up") move(-1);
    else if (event.action === "wheel-down") move(1);
  });
  THREADS.forEach(([state, title, project, age, word], i) => {
    const y = 2 + i;
    const focused = i === marked;
    const symbol = state ? icon(state, { bold: true }) : { text: " " };
    const style: Style = LOUD.has(state) ? { bold: true } : focused ? {} : QUIET;
    if (focused) surface.paint({ x: 0, y, width, height: 1 }, { paper: "marked" });
    if (focused) surface.text(0, y, [icon("bar")]);
    surface.text(1, y, [symbol]);
    surface.text(3, y, title, style, width - 43);
    surface.text(width - 38, y, word, { ink: symbol.style?.ink ?? "text" }, 16);
    surface.text(width - 20, y, project, QUIET, 14);
    surface.text(width - 1 - age.length, y, age, QUIET);
    surface.hit({ x: 0, y, width, height: 1 }, (event) => {
      if (event.action !== "press") return false;
      move(i - marked);
      return true;
    });
  });
  surface.text(1, 19, [
    icon("closed"),
    { text: " 2 snoozed   ", style: QUIET },
    icon("closed"),
    { text: " 23 settled", style: QUIET },
  ]);
  surface.rule(height - 3);
  const [state, , project, , word] = THREADS[marked]!;
  surface.text(1, height - 2, [
    { text: project },
    { text: `  ${word}`, style: { ink: (state && icon(state).style?.ink) ?? "text" } },
    { text: "  Claude Opus 5.5, High", style: QUIET },
  ]);
}

function drawStyles(surface: Surface): void {
  surface.line(0, {
    spans: [{ text: " Styles", style: { bold: true } }],
    right: [{ text: terminal.capabilities.colors, style: QUIET }],
  });
  surface.rule(
    1,
    [icon("working"), { text: " Working 2m 14s", style: { ink: "working" } }],
    [{ text: "Opus 5.5", style: QUIET }],
  );
  INKS.forEach((ink, i) => {
    const spans: ReadonlyArray<Span> = [
      { text: ink.padEnd(10), style: { ink } },
      { text: "bold ", style: { ink, bold: true } },
      { text: "italic", style: { ink, italic: true } },
      { text: " " },
      { text: " marked ", style: { ink, paper: "marked" } },
      { text: " selected ", style: { ink, paper: "selected" } },
      { text: " added ", style: { ink, paper: "added" } },
      { text: " removed ", style: { ink, paper: "removed" } },
    ];
    surface.text(3, 2 + i, spans);
  });
  surface.text(
    3,
    21,
    ["👨‍👩‍👧", "🇩🇪", "❤️", "1️⃣", "日本", "é", "한국", "✅"].map((text) => ({ text: `${text}|` })),
  );
  surface.text(32, 21, "rm\u{200b} -rf \u{202e}gpj.exe\u{1b}[31m", { ink: "failed" });
}

const PROMPT = icon("prompt", { bold: true });
const time = (text: string) => [{ text, style: QUIET }];
const answer = createMarkdown("answer");
const ANSWER = `The drift comes from \`useMatchClock\`. It counts ticks, and the browser sends fewer of them while the tab is in the background. I will store **when the clock started** and work out the rest from that:

\`\`\`ts
const now = pausedAt ?? performance.now();
return Math.max(0, limit - (now - startedAt));  // ms
\`\`\`

| Case | Before | After |
|---|---|---|
| Pause of 5 s | +0.4 s | 0.0 s |
| Tab in background | +1.1 s | 0.0 s |
| Golden score, 3 pauses | +0.9 s | 0.0 s |

1. Read the [web docs](https://developer.mozilla.org) first
   - ~~ticks~~ and *time*, 日本語の文章はどこでも改行できます。長い文章も同じです。
2. Then test

> [!NOTE]
> Shortcuts stay as they are.

`;
const CONVERSATION: ReadonlyArray<Block> = [
  createText(
    "question",
    "Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it. Leave the operator shortcuts as they are.",
    { symbol: PROMPT, right: time("14:02"), style: { bold: true } },
  ),
  answer,
];

function drawConversation(surface: Surface): void {
  answer.update(ANSWER + streamed, stream !== null);
  surface.line(0, {
    spans: [{ text: " Golden score timer drifts after a pause", style: { bold: true } }],
  });
  surface.rule(1);
  const height = surface.height - 3;
  surface.selectable({ x: 0, y: 2, width: surface.width, height });
  const lines = CONVERSATION.flatMap((block) => [...block.lines(surface.width), { spans: [] }]);
  const from = Math.max(0, lines.length - height);
  lines.slice(from).forEach((line, i) => surface.line(2 + i, line));
}

const PATCH = `@@ -18,6 +18,7 @@ export function useMatchClock(limit: number)
   const [pausedAt, setPausedAt] = useState<number | null>(null);
   const [startedAt, setStartedAt] = useState(() => performance.now());
-  const [ticks, setTicks] = useState(0);
-  const left = limit - ticks * TICK_MS;
+  const now = pausedAt ?? performance.now();
+  // Ticks stop in background tabs. The start time does not.
+  const left = Math.max(0, limit - (now - startedAt));
 
   const matte = useCallback(() => setPausedAt(performance.now()), []);
@@ -31,2 +31,3 @@ const hajime = useCallback(() => {
-    setPausedAt(null);
+    setStartedAt((s) => s + (performance.now() - (pausedAt ?? 0)));
+    setPausedAt(null);
   }, [pausedAt]);
`;
const diff = createDiff("diff", PATCH);
const note = createText("note", "Bitte null und 0 unterscheiden, a pause at 0 ms is possible.", {
  gutter: 0,
});

function drawDiff(surface: Surface): void {
  const { width } = surface;
  surface.line(0, { spans: [{ text: " Turn changes", style: { bold: true } }] });
  surface.rule(1);
  const file = { path: "src/clock/useMatchClock.ts", additions: 14, deletions: 11, open: true };
  const lines = [fileLine(file, width)];
  const rows = diff.rows(width);
  rows.forEach(({ line, item }, i) => {
    lines.push(line);
    if (item === 7 && rows[i + 1]?.item !== 7) lines.push(...underDiff(note.lines(width - 8)));
  });
  surface.selectable({ x: 0, y: 2, width, height: surface.height - 3 });
  lines.forEach((line, y) => surface.line(2 + y, line));
}

const png = process.env.DEMO_IMAGE ? NodeFS.readFileSync(process.env.DEMO_IMAGE) : null;

/** The mark moves the picture. */
function drawImage(surface: Surface): void {
  surface.line(0, { spans: [{ text: " Image", style: { bold: true } }] });
  surface.rule(1);
  if (png === null) return void surface.text(1, 3, "Set DEMO_IMAGE to a PNG file.");
  const most = { width: surface.width - 20, height: surface.height - 8 };
  const size = imageCells(png, most, terminal.capabilities.cellPixels);
  if (size === null) return;
  surface.text(0, 4, "text at the left");
  const shown = surface.image({ x: 18, y: 2 + marked, ...size }, { id: "demo", png });
  surface.text(1, surface.height - 3, shown ? `${size.width}x${size.height}` : "[Image: demo.png]");
}

renderer.setView((surface) => {
  PAGES[page](surface);
  surface.text(1, surface.height - 1, [
    { text: "↑↓", style: { bold: true } },
    { text: ` move   ${copied ? `Copied: ${copied}` : streamed.slice(-60)}`, style: QUIET },
  ]);
});

terminal.onEvent((event) => {
  if (event.type !== "key") return;
  if (event.key === "up") move(-1);
  else if (event.key === "down") move(1);
  else if (event.key === "tab") page = names[(names.indexOf(page) + 1) % names.length]!;
  else if (event.key === "n") renderer.configure({ nerdFont: (nerd = !nerd) });
  else if (event.key === "space") {
    if (stream) clearInterval(stream);
    let count = 0;
    stream = stream
      ? null
      : // oxlint-disable-next-line effecttsgo/global-timers -- a plain script
        setInterval(() => {
          streamed += `token${count++} `;
          renderer.request("data");
        }, 5);
  } else if (event.key === "q" || (event.ctrl && (event.key === "c" || event.key === "q"))) {
    renderer.stop();
    terminal.restore();
    process.exit(0);
  }
  renderer.request("input");
});
