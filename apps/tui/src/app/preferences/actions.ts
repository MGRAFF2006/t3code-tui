/** The way to the settings, and each of them by its name in Ctrl+K. */
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App, Area } from "../types.ts";
import { createSettingsPage, type SettingsPage } from "./page.ts";
import { scopesOf } from "./sources.ts";

const SETTINGS = ["settings"];
const settingsOf = (app: App): SettingsPage | null => {
  const page = app.page();
  return page.places().includes("settings") ? (page as SettingsPage) : null;
};
/** The page of this terminal, the machines and projects, and not that of an agent. */
const generalOf = (app: App) => (app.page().key === "settings" ? settingsOf(app) : null);
const withPage = (run: (page: SettingsPage) => void) => (app: App) => {
  const page = settingsOf(app);
  if (page) run(page);
};

/** The page with this setting marked. Nothing changes by that. */
export function openSetting(app: App, scope: string, id: string): void {
  const page = generalOf(app);
  if (page) page.show(scope, id);
  else app.push(createSettingsPage(app, scope, id));
}

export const settingsActions: ReadonlyArray<Action> = [
  {
    id: "settings.open",
    name: "Settings",
    terms: ["preferences", "options", "configure"],
    when: (app) => generalOf(app) === null || OPEN_ALREADY,
    run: (app) => app.push(createSettingsPage(app)),
  },
  {
    id: "settings.change",
    name: "Change this setting",
    on: "setting",
    where: SETTINGS,
    when: (app) => {
      const setting = settingsOf(app)?.setting();
      return setting != null && (setting.locked ?? true);
    },
    run: withPage((page) => page.change()),
  },
  {
    id: "settings.reset",
    name: (app) => {
      const away = settingsOf(app)?.setting()?.away;
      return away === undefined
        ? "Back to the default"
        : `${away[0]!.toUpperCase()}${away.slice(1)}`;
    },
    keys: ["x"],
    where: SETTINGS,
    on: "setting",
    hint: "default",
    help: "back to the default",
    when: (app) => {
      const setting = settingsOf(app)?.setting();
      return (
        setting != null && (setting.locked ?? (setting.changed || "This already is the default."))
      );
    },
    run: withPage((page) => page.reset()),
  },
  {
    id: "settings.test",
    name: "Try this address",
    terms: ["test", "check", "telemetry"],
    keys: ["t"],
    where: SETTINGS,
    on: "setting",
    hint: "try it",
    help: "try an address",
    when: (app) => settingsOf(app)?.setting()?.test !== undefined,
    run: (app) => settingsOf(app)?.setting()?.test?.(),
  },
  {
    id: "settings.scope",
    name: "Settings for something else",
    terms: ["machine", "project", "scope"],
    keys: ["o"],
    asksAtOnce: true,
    where: SETTINGS,
    on: "setting",
    hint: "for what",
    help: "this terminal, a machine, a project",
    when: (app) => settingsOf(app)?.canSwitch() === true,
    run: withPage((page) => page.switchScope()),
  },
];

/** Every setting under its own name leads to its row. With several machines it says of which one. */
export const settingCommands: NonNullable<Area["more"]> = (app) => {
  const several = app.overview().hosts.filter(({ phase }) => phase === "connected").length > 1;
  return scopesOf(app).flatMap((scope) =>
    (scope.named === false ? [] : scope.settings()).map((setting): Action => ({
      id: `setting.${scope.key}.${setting.id}`,
      name: `${setting.name}${several && scope.key.startsWith("machine:") ? `, ${scope.name}` : ""}${setting.value === "" ? "" : `: ${setting.value}`}`,
      terms: [setting.group, scope.name, "setting", ...(setting.terms ?? [])],
      run: () => openSetting(app, scope.key, setting.id),
    })),
  );
};
