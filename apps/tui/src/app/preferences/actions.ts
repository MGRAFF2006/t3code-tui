/** The way to the settings, and each of them by its name in Ctrl+K. */
import type { Action, App, Area } from "../types.ts";
import { changeSetting } from "./change.ts";
import { createSettingsPage, type SettingsPage } from "./page.ts";
import { scopesOf } from "./sources.ts";

const SETTINGS = ["settings"];
const settingsOf = (app: App): SettingsPage | null => {
  const page = app.page();
  return page.places().includes("settings") ? (page as SettingsPage) : null;
};
const withPage = (run: (page: SettingsPage) => void) => (app: App) => {
  const page = settingsOf(app);
  if (page) run(page);
};

export const settingsActions: ReadonlyArray<Action> = [
  {
    id: "settings.open",
    name: "Settings",
    terms: ["preferences", "options", "configure"],
    when: (app) => settingsOf(app) === null,
    run: (app) => app.push(createSettingsPage(app)),
  },
  {
    id: "settings.change",
    name: "Change this setting",
    on: "setting",
    where: SETTINGS,
    when: (app) => settingsOf(app)?.setting() != null,
    run: withPage((page) => page.change()),
  },
  {
    id: "settings.reset",
    name: "Back to the default",
    keys: ["x"],
    where: SETTINGS,
    on: "setting",
    hint: "default",
    help: "back to the default",
    when: (app) => {
      const setting = settingsOf(app)?.setting();
      return setting == null ? false : setting.changed || "This already is the default.";
    },
    run: withPage((page) => page.reset()),
  },
  {
    id: "settings.scope",
    name: "Settings for something else",
    terms: ["machine", "project", "scope"],
    keys: ["o"],
    where: SETTINGS,
    on: "setting",
    hint: "for what",
    help: "this terminal, a machine, a project",
    when: (app) => settingsOf(app)?.canSwitch() === true,
    run: withPage((page) => page.switchScope()),
  },
];

/** Every setting under its own name. What applies to more than this terminal says to what. */
export const settingCommands: NonNullable<Area["more"]> = (app) =>
  scopesOf(app).flatMap((scope, index) =>
    (scope.named === false ? [] : scope.settings()).map((setting): Action => ({
      id: `setting.${scope.key}.${setting.id}`,
      name: `${setting.name}${index === 0 ? "" : `, ${scope.name}`}: ${setting.value}`,
      terms: [setting.group, "setting", ...(setting.terms ?? [])],
      when: () => setting.locked ?? true,
      run: () => changeSetting(app, setting),
    })),
  );
