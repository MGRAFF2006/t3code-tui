/** The settings of this terminal client. They are kept on this machine and no other client reads them. */
import { WIDEST } from "../../ui/blocks/bars.ts";
import type { App } from "../types.ts";
import { openVoiceSettings } from "../voice/settings.ts";
import { askingSettings } from "./asking.ts";
import { backgroundUpdates, enterInBox, formulas, openAt, toolCalls } from "./chat.ts";
import { DECIDED } from "./decided.ts";
import { listSettings } from "./list.ts";
import { BACK, one, put } from "./own.ts";
import { paletteSetting } from "./palette.ts";
import type { Setting, Source } from "./types.ts";
import { COMMAND } from "../../name.ts";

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

function terminalShell(app: App): Setting {
  const { terminalShell: now } = app.settings();
  return {
    id: "terminalShell",
    group: "Terminals",
    name: "Shell",
    terms: ["bash", "zsh", "fish", "program", "terminal"],
    about:
      "For new terminals opened in this client. A machine that does not have it takes its usual one.",
    value: now ?? "that of the machine",
    usual: "that of the machine",
    changed: now !== null,
    change: {
      kind: "text",
      text: now ?? "",
      placeholder: "fish, or /usr/bin/zsh. Empty: that of the machine",
      set: (text) => {
        const shell = text.trim();
        if (/\s-/u.test(shell)) return "Only the program, without arguments.";
        put(app, { terminalShell: shell === "" ? null : shell });
        return null;
      },
    },
    reset: () => put(app, { terminalShell: null }),
    back: BACK,
  };
}

const KNOWS = "It knows patterns, not every secret";

function settingsOf(app: App): ReadonlyArray<Setting> {
  const { bell, notifications, editor } = app.settings();
  const screen = app.capabilities();
  const silent = !bell && !notifications ? "Both the bell and notifications are off." : null;
  const alerts = "Alerts while the terminal is not in front";
  return [
    openAt(app),
    toolCalls(app),
    backgroundUpdates(app),
    formulas(app),
    enterInBox(app),
    one(
      app,
      "enterWhileWorking",
      [
        ["queue", "queues", "the message waits for the end of the turn"],
        ["steer", "steers", "the agent reads it at its next step"],
      ],
      {
        group: "Conversation",
        name:
          app.settings().enterInBox === "line"
            ? "While the agent works, ^S"
            : "While the agent works, Enter",
        terms: ["queue", "steer", "follow-up"],
        about:
          app.settings().enterInBox === "line"
            ? "What ^S does with a message then. ^K has the other one."
            : "What Enter does with a message then. ^S does the other one.",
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
        terms: ["resize", "shrink", "image", "attachment", "original", "size", "dimensions"],
        about:
          "Whether a picture is made smaller before it goes to the agent. Only PNG pictures can be.",
      },
    ),
    ...listSettings(app),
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
    paletteSetting(app),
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
        terms: ["appearance", "dark theme", "light theme", "dark mode"],
        about: "Against the background of your terminal one is painted.",
      },
    ),
    one(
      app,
      "textWidth",
      [
        ["good", `${WIDEST} columns`, "in the middle of a wider window"],
        ["all", "all there is"],
      ],
      {
        group: "Look",
        name: "Width of the text",
        terms: ["columns", "wide", "conversation", "full width", "maximum"],
        about: "Diffs and shells always take all of it.",
      },
    ),
    one(
      app,
      "quietText",
      [
        ["normal", "normal"],
        ["stronger", "stronger"],
      ],
      {
        group: "Look",
        name: "Quiet text",
        terms: ["contrast", "grey", "dim", "faint", "readable"],
        about: "Times, projects and hints. It cannot get stronger than the text of your terminal.",
      },
    ),
    one(
      app,
      "clock",
      [
        ["24", "24 hours"],
        ["12", "12 hours"],
      ],
      {
        group: "Look",
        name: "Clock",
        terms: ["time format", "am", "pm", "hours"],
        about: "For every time on every page. Dates stay as they are.",
      },
    ),
    one(
      app,
      "limits",
      [
        ["used", "what is used"],
        ["left", "what is left"],
      ],
      {
        group: "Look",
        name: "Usage limits show",
        terms: ["usage", "percent", "remaining", "quota"],
        about: "In Usage.",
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
    one(
      app,
      "pullLinks",
      [
        ["here", "here"],
        ["browser", "in the browser"],
      ],
      {
        group: "Pages",
        name: "Links to pull requests open",
        terms: ["pr", "github", "link", "browser"],
        about: "The lists of pull requests, and links to files, always open them here.",
      },
    ),
    one(
      app,
      "children",
      [
        ["place", "in its place"],
        ["beside", "beside it"],
      ],
      {
        group: "Pages",
        name: "Subagents and side chats open",
        terms: ["agent", "aside", "panels", "split"],
        about: "In place of the conversation or beside it. Beside needs 160 columns.",
      },
    ),
    one(
      app,
      "turnChanges",
      [
        ["closed", "stay closed"],
        ["beside", "open beside"],
      ],
      {
        group: "Pages",
        name: "Changes after a turn",
        terms: ["diff", "panel", "automatic", "split"],
        about: "From 160 columns, never while you write or read further up. ^D goes there.",
      },
    ),
    ...askingSettings(app),
    {
      id: "voice",
      group: "Speech",
      name: "Dictating and reading aloud",
      terms: ["voice", "microphone", "speech", "language", "dictionary", "speak"],
      value: "",
      about:
        "Where voice and text go, language, your words, the voice that reads, keys of services.",
      changed: false,
      usual: "",
      enter: "open",
      change: { kind: "open", run: () => openVoiceSettings(app, null) },
      reset: () => {},
    },
    terminalShell(app),
    one(
      app,
      "terminalFolder",
      [
        ["thread", "where the thread works", "such as its worktree"],
        ["project", "in the project", "also for a thread with a worktree"],
      ],
      {
        group: "Terminals",
        name: "New terminals begin",
        terms: ["folder", "directory", "cwd", "worktree"],
        about:
          "For new terminals opened in this client. Project scripts run where the thread works.",
      },
    ),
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
        about: `Asks GitHub and sends nothing about you. \`${COMMAND} update\` works in any case.`,
      },
    ),
    {
      ...one(
        app,
        "broadcast",
        [
          [false, "off"],
          [true, "on"],
        ],
        {
          group: "More",
          name: "Broadcast mode",
          terms: [
            "hide",
            "mask",
            "secret",
            "stream",
            "present",
            "share",
            "privacy",
            "mail",
            "token",
          ],
          about:
            "Mail, network addresses, keys, tokens and prices show as dots. Copying takes the real text.",
        },
      ),
      ...(!app.settings().broadcast && { back: KNOWS }),
    },
    one(
      app,
      "plain",
      [
        [false, "off"],
        [true, "on"],
      ],
      {
        group: "More",
        name: "Plain mode",
        terms: ["screen reader", "orca", "accessibility", "blind", "speech", "text"],
        about: `Text for screen readers, tried with Orca's log, not yet by a person who uses one. Also \`${COMMAND} --plain\`.`,
      },
    ),
    ...DECIDED,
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
