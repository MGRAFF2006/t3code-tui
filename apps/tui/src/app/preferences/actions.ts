/** The settings of this terminal, as commands. The settings page of a later slice lists them too. */
import { waiting } from "../threads/state.ts";
import type { Settings } from "../settings.ts";
import type { Action, App } from "../types.ts";

const choose =
  <K extends keyof Settings>(
    title: string,
    key: K,
    values: ReadonlyArray<readonly [value: Settings[K], label: string, note: string]>,
  ) =>
  (app: App) =>
    app.open({
      kind: "choose",
      title,
      answers: values.map(([value, label, note], index) => ({
        key: String(index + 1),
        label: `${label}${app.settings()[key] === value ? "  ✓" : ""}`,
        note,
        run: () => {
          app.change({ [key]: value } as Partial<Settings>);
          app.say(`${title}: ${label}`);
        },
      })),
    });

const PLAIN = "● ✓ ✗ ? ! ◷";
const ICONS = "\uf111 \uf00c \uf00d \uf128 \uf132 \uf017";

/** Asked once, when the first list is there. A terminal cannot say which font it has. */
export function askForSymbols(app: App): void {
  if (app.settings().symbols !== null) return;
  const choose = (symbols: "plain" | "nerd") => () => app.change({ symbols });
  app.open({
    kind: "choose",
    title: "Which row looks right? Icons need a Nerd Font",
    low: true,
    answers: [
      { key: "1", label: `${PLAIN}   `, note: "plain symbols", run: choose("plain") },
      { key: "2", label: `${ICONS}   `, note: "icons", run: choose("nerd") },
    ],
    closed: () => {
      // Esc keeps the plain ones, and the question does not come again.
      queueMicrotask(() => {
        if (app.settings().symbols === null) app.change({ symbols: "plain" });
      });
    },
  });
}

/** Waits for the first list. Whoever is already doing something is not disturbed. */
export function askWhenListed(app: App): void {
  let stop = () => {};
  const look = () => {
    // It hides a part of the list, so it waits until nobody else does.
    if (app.overview().threads.length === 0 || waiting(app.overview()).length > 0) return;
    stop();
    // Keys typed while the program started belong to the list, not to this question.
    app.clock.later(300, () => {
      if (app.page().key === "threads" && app.isFree()) askForSymbols(app);
    });
  };
  stop = app.client.overview.subscribe(look);
  look();
}

export const settingsActions: ReadonlyArray<Action> = [
  {
    id: "setting.enter",
    name: "While the agent works, Enter",
    terms: ["queue", "steer"],
    run: choose("While the agent works, Enter", "enterWhileWorking", [
      ["queue", "queues", "the message waits for the end of the turn"],
      ["steer", "steers", "the agent reads it at its next step"],
    ]),
  },
  {
    id: "setting.symbols",
    name: "Symbols",
    terms: ["nerd font", "icons"],
    run: choose("Symbols", "symbols", [
      ["plain", "Plain", "● ✓ ✗ ◷ work with every font"],
      ["nerd", "Nerd Font", "    are icons if your font has them"],
    ]),
  },
  {
    id: "setting.colours",
    name: "Light or dark",
    terms: ["theme", "colors"],
    run: choose("Light or dark", "colours", [
      ["terminal", "Like the terminal", "follows it when it changes"],
      ["dark", "Dark", "always"],
      ["light", "Light", "always"],
    ]),
  },
  {
    id: "setting.updates",
    name: "Look for new versions",
    terms: ["update", "upgrade"],
    run: choose("Look for new versions", "updateCheck", [
      [true, "Once a day", "asks GitHub and sends nothing about you"],
      [false, "Never", "`t3-tui update` still works"],
    ]),
  },
  {
    id: "setting.bell",
    name: "Bell when a thread needs you",
    terms: ["sound", "notification"],
    run: choose("Bell when a thread needs you", "bell", [
      [true, "On", "rings while the terminal is not in front"],
      [false, "Off", "the title still counts them"],
    ]),
  },
];
