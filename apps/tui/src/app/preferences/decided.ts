/** What the desktop app can set and this program does not. Whoever looks for one of them finds why. */
import type { Setting } from "./types.ts";

/** Nothing in it can be changed. */
export const DECIDED_GROUP = "Decided elsewhere";

type Decided = readonly [
  id: string,
  name: string,
  value: string,
  why: string,
  terms: ReadonlyArray<string>,
];

const ALL: ReadonlyArray<Decided> = [
  [
    "font",
    "Font and its size",
    "your terminal's",
    "A terminal program cannot choose them.",
    ["family", "zoom", "text size", "ligatures"],
  ],
  [
    "language",
    "Language",
    "English",
    "This program has no other one yet.",
    ["locale", "deutsch", "translation"],
  ],
  [
    "density",
    "Room between rows",
    "none",
    "A row is one line, so more fits on the screen.",
    ["compact", "comfortable", "density", "spacing"],
  ],
  [
    "navigation",
    "What the menu leads to",
    "Ctrl+K",
    "There is no bar with buttons here. Every page is in Ctrl+K by its name.",
    ["navigation", "sidebar", "destinations"],
  ],
  [
    "themes",
    "Themes of your own",
    "not yet",
    "The colours are those of your terminal. T3 in the browser makes, imports and shares themes.",
    ["theme", "import", "share", "palette"],
  ],
  ["effort", "Effort of the model", "in words", "Words can be read everywhere.", ["bars", "dots"]],
  [
    "wrap",
    "Long lines of code",
    "wrapped",
    "Nothing scrolls sideways, so nothing is out of sight.",
    ["wrap", "word wrap", "overflow", "code"],
  ],
  ["motion", "Animations", "none", "Nothing moves here.", ["motion", "reduce", "spinner"]],
  [
    "html",
    "HTML pages of an agent",
    "in the browser",
    "A terminal cannot show them.",
    ["preview", "visual", "render"],
  ],
  ["details", "Thread details", "everything", "They only show when you open them.", ["metadata"]],
  [
    "recent",
    "First in Ctrl+K",
    "what you used last",
    "So Enter mostly goes where you were.",
    ["palette", "command", "recent"],
  ],
  [
    "skills",
    "Skills in the box",
    "under / and $",
    "Both keys find them, as agents differ in it.",
    ["slash", "dollar", "commands"],
  ],
  [
    "merge",
    "How a pull request is merged",
    "asks",
    "It asks each time, with what the repository allows.",
    ["squash", "rebase", "merge method"],
  ],
  [
    "analytics",
    "Usage data of this program",
    "sends none",
    "What T3 itself sends is a setting of its machine.",
    ["telemetry", "analytics", "privacy"],
  ],
];

const nothing = () => {};

export const DECIDED: ReadonlyArray<Setting> = ALL.map(([id, name, value, why, terms]) => ({
  id: `decided:${id}`,
  group: DECIDED_GROUP,
  name,
  terms,
  value,
  usual: value,
  about: why,
  changed: false,
  change: { kind: "open", run: nothing },
  reset: nothing,
  locked: why,
  folded: true,
}));
