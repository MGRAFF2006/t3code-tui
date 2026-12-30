/** The settings of this terminal client. They are kept on this machine and no other client reads them. */
import { DEFAULTS, type Settings } from "../settings.ts";
import type { App } from "../types.ts";
import type { Setting, Source } from "./types.ts";

type Key = keyof Settings;
type Value<K extends Key> = readonly [value: Settings[K], label: string, note?: string];
type Words = Pick<Setting, "group" | "name" | "about"> & Partial<Pick<Setting, "terms" | "idle">>;

const BACK = "^Z undoes";
function put(app: App, next: Partial<Settings>): void {
  const now = app.settings();
  const before = Object.fromEntries(
    Object.keys(next).map((key) => [key, now[key as Key]]),
  ) as Partial<Settings>;
  app.change(next);
  app.undo.push(async () => {
    app.change(before);
    return { ok: true };
  });
}

function one<K extends Key>(
  app: App,
  key: K,
  values: ReadonlyArray<Value<K>>,
  words: Words,
): Setting {
  // null stands for "not asked yet", which is the first value.
  const usual = DEFAULTS[key] ?? values[0]![0];
  const now = app.settings()[key] ?? usual;
  const set = (value: Settings[K]) => put(app, { [key]: value } as Partial<Settings>);
  const labelOf = (value: Settings[K]) =>
    values.find(([each]) => each === value)?.[1] ?? String(value);
  const other = values.find(([value]) => value !== now);
  return {
    id: key,
    ...words,
    value: labelOf(now),
    usual: labelOf(usual),
    changed: now !== usual,
    change:
      values.length === 2 && other
        ? { kind: "flip", to: other[1], set: () => set(other[0]) }
        : {
            kind: "choose",
            choices: () =>
              values.map(([value, label, note]) => ({
                label,
                ...(note !== undefined && { note }),
                on: value === now,
                set: () => set(value),
              })),
          },
    reset: () => set(usual),
    back: BACK,
  };
}

const ON_OFF = [
  [true, "on"],
  [false, "off"],
] as const;

const WAYS = {
  terminal: "Shown by your terminal, also over SSH.",
  desktop: "Shown by the desktop of this machine, since this terminal has none. Not over SSH.",
  macos: "Shown by macOS, since this terminal has none. A click cannot lead to the thread.",
} as const;

const NARROWEST = 20;

function listWidth(app: App): Setting {
  const { listWidth: now } = app.settings();
  return {
    id: "listWidth",
    group: "Look",
    name: "Width of the thread list",
    terms: ["columns", "sidebar"],
    about: "Beside a page, from 110 columns on. + and - change it there.",
    value: now === null ? "by the window" : `${now} columns`,
    usual: "by the window",
    changed: now !== null,
    change: {
      kind: "text",
      text: now === null ? "" : String(now),
      placeholder: "Columns, such as 42. Empty: by the window",
      set: (text) => {
        const columns = Number(text.trim());
        if (text.trim() === "") put(app, { listWidth: null });
        else if (!Number.isInteger(columns) || columns < NARROWEST)
          return `Write a whole number from ${NARROWEST} on.`;
        else put(app, { listWidth: columns });
        return null;
      },
    },
    reset: () => put(app, { listWidth: null }),
    back: BACK,
  };
}

function settingsOf(app: App): ReadonlyArray<Setting> {
  const { bell, notifications, editor } = app.settings();
  const screen = app.capabilities();
  const silent = !bell && !notifications ? "Both the bell and notifications are off." : null;
  const alerts = "Alerts while the terminal is not in front";
  return [
    one(
      app,
      "enterWhileWorking",
      [
        ["queue", "queues", "the message waits for the end of the turn"],
        ["steer", "steers", "the agent reads it at its next step"],
      ],
      {
        group: "Conversation",
        name: "While the agent works, Enter",
        terms: ["queue", "steer", "follow-up"],
        about: "What Enter does with a message then. ^S does the other one.",
      },
    ),
    one(
      app,
      "shrinkImages",
      [
        [true, "smaller", "2,000 pixels at most, which every agent takes"],
        [false, "as they are", "some agents refuse large ones"],
      ],
      {
        group: "Conversation",
        name: "Large pictures are sent",
        terms: ["resize", "shrink", "image", "attachment", "original"],
        about:
          "Whether a picture is made smaller before it goes to the agent. Only PNG pictures can be.",
      },
    ),
    one(
      app,
      "symbols",
      [
        ["plain", "plain", "● ✓ ✗ ◷ work with every font"],
        ["nerd", "Nerd Font", "    are icons if your font has them"],
      ],
      {
        group: "Look",
        name: "Symbols",
        terms: ["nerd font", "icons"],
        about: "Icons need a Nerd Font. Without one they are boxes.",
      },
    ),
    one(
      app,
      "colours",
      [
        ["terminal", "like the terminal", "follows it when it changes"],
        ["dark", "dark", "always"],
        ["light", "light", "always"],
      ],
      {
        group: "Look",
        name: "Light or dark",
        terms: ["theme", "colors", "appearance"],
        about: "The colours themselves come from your terminal.",
      },
    ),
    listWidth(app),
    one(
      app,
      "listHidden",
      [
        [false, "shown"],
        [true, "hidden"],
      ],
      {
        group: "Look",
        name: "Thread list beside a page",
        terms: ["sidebar"],
        about: "Hidden, Esc still reaches it. w does the same.",
      },
    ),
    one(
      app,
      "diffLayout",
      [
        ["auto", "when there is room", "from 160 columns for the diff alone"],
        ["split", "always", "the diff takes the whole screen"],
        ["stacked", "never", "old lines above the new ones"],
      ],
      {
        group: "Changes",
        name: "Old and new side by side",
        terms: ["split", "stacked", "diff"],
        about: "How a diff stands on the page.",
      },
    ),
    one(
      app,
      "diffFiles",
      [
        ["some", "the first ones", "up to a few screens"],
        ["open", "all", "can take a moment for large changes"],
        ["closed", "none", "a list of files"],
      ],
      {
        group: "Changes",
        name: "Files open at the start",
        terms: ["diff", "collapsed"],
        about: "Which files of a diff are open when you come to it.",
      },
    ),
    one(
      app,
      "diffIgnoreWhitespace",
      [
        [false, "shown"],
        [true, "ignored"],
      ],
      {
        group: "Changes",
        name: "Changes of blanks only",
        terms: ["whitespace", "diff"],
        about: "Lines where only blanks changed.",
      },
    ),
    one(
      app,
      "diffColours",
      [
        ["red-green", "red and green"],
        ["blue-orange", "blue and orange"],
      ],
      {
        group: "Changes",
        name: "Colours of changes",
        terms: ["diff", "colors", "blind", "orange"],
        about: "For what was added and removed, also in counts.",
      },
    ),
    one(app, "bell", ON_OFF, {
      group: alerts,
      name: "Bell",
      terms: ["sound", "notification", "alert"],
      about: "A sound or a mark at the tab, as your terminal does it.",
    }),
    one(app, "notifications", ON_OFF, {
      group: alerts,
      name: "Notifications",
      terms: ["system", "desktop", "alert", "banner"],
      about: WAYS[screen.notifications ?? "terminal"],
      idle:
        screen.notifications !== null
          ? null
          : screen.multiplexer === "tmux"
            ? "Here they need `allow-passthrough on` in tmux and a terminal that has them."
            : "Neither this terminal nor its desktop has them here. The bell works.",
    }),
    one(app, "alertNeeds", ON_OFF, {
      group: alerts,
      name: "When a thread needs you",
      terms: ["approval", "question", "input", "notification"],
      about: "Approvals, questions, plans and requests of guests.",
      idle: silent,
    }),
    one(app, "alertFailed", ON_OFF, {
      group: alerts,
      name: "When a thread fails",
      terms: ["error", "limit", "notification"],
      about: "Also when a usage limit stops it.",
      idle: silent,
    }),
    one(app, "alertDone", ON_OFF, {
      group: alerts,
      name: "When a turn is done",
      terms: ["completed", "finished", "only when needed", "notification"],
      about: "Off: you only hear of what needs you and of failures.",
      idle: silent,
    }),
    one(app, "progress", ON_OFF, {
      group: alerts,
      name: "Progress in the tab",
      terms: ["taskbar", "working"],
      about: "While the open thread works. The title counts who needs you in any case.",
      idle: screen.progress ? null : "This terminal does not show progress.",
    }),
    {
      id: "editor",
      group: "Files",
      name: "Editor for “Open in editor”",
      terms: ["vs code", "cursor", "zed"],
      about: "The first one you choose there stays. x lets it ask again. e always uses $EDITOR.",
      value: editor ?? "asks",
      usual: "asks",
      changed: editor !== null,
      change: { kind: "flip", to: "asks", set: () => put(app, { editor: null }) },
      locked: editor === null ? "Choose one with “Open in editor” on a file." : null,
      reset: () => put(app, { editor: null }),
      back: BACK,
    },
    one(
      app,
      "updateCheck",
      [
        [true, "once a day"],
        [false, "never"],
      ],
      {
        group: "Program",
        name: "Look for new versions",
        terms: ["update", "upgrade"],
        about: "Asks GitHub and sends nothing about you. `t3-tui update` works in any case.",
      },
    ),
  ];
}

export const terminalSource: Source = (app) => [
  {
    key: "terminal",
    name: "This terminal",
    note: "kept on this machine",
    settings: () => settingsOf(app),
  },
];
