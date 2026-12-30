/** The settings of this terminal, as commands. The settings page of a later slice lists them too. */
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
      ["dark", "Dark", "where the terminal does not say its colours"],
      ["light", "Light", "where the terminal does not say its colours"],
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
