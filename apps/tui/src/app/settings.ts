/** What belongs to this terminal client alone, in ~/.config/t3-tui/settings.json. Unknown entries are kept. */
// oxlint-disable effecttsgo/node-builtin-import -- read before anything heavy loads
import * as NodePath from "node:path";
import { clientFolders, readText, writeText } from "../client/files.ts";
import { type Kept, keptFiles, keptInMemory } from "./kept.ts";

export interface Settings {
  /** What Enter does while the agent works. Ctrl+S does the other one. */
  readonly enterWhileWorking: "queue" | "steer";
  /** Columns of the thread list at the side. null: by the width of the terminal. */
  readonly listWidth: number | null;
  readonly listHidden: boolean;
  /** Makes large pictures smaller before they are sent. */
  readonly shrinkImages: boolean;
  /** null until the person was asked once. */
  readonly symbols: "plain" | "nerd" | null;
  readonly colours: "terminal" | "dark" | "light";
  /** Both only ring while the terminal is not in front. */
  readonly bell: boolean;
  readonly notifications: boolean;
  /** What they are about. */
  readonly alertNeeds: boolean;
  readonly alertFailed: boolean;
  readonly alertDone: boolean;
  /** Shows in the terminal's tab that the open thread works. */
  readonly progress: boolean;
  /** The graphical editor for files, by T3's name for it. null: asks. */
  readonly editor: string | null;
  /** Asks GitHub once a day whether there is a newer version. */
  readonly updateCheck: boolean;
  /** The second one is for people who cannot tell red from green. */
  readonly diffColours: "red-green" | "blue-orange";
  /** Old and new side by side: where there is room for it, always, or never. */
  readonly diffLayout: "auto" | "split" | "stacked";
  readonly diffIgnoreWhitespace: boolean;
  /** Which files of a diff are open at the start. `some`: the first ones, up to a few screens. */
  readonly diffFiles: "some" | "open" | "closed";
}

export const DEFAULTS: Settings = {
  enterWhileWorking: "queue",
  listWidth: null,
  listHidden: false,
  shrinkImages: true,
  symbols: null,
  colours: "terminal",
  bell: false,
  notifications: false,
  alertNeeds: true,
  alertFailed: true,
  alertDone: true,
  progress: true,
  editor: null,
  updateCheck: true,
  diffLayout: "auto",
  diffColours: "red-green",
  diffIgnoreWhitespace: false,
  diffFiles: "some",
};

export interface SettingsFile {
  readonly read: () => Settings;
  /** Returns a sentence when it could not be saved. */
  readonly write: (settings: Settings) => string | null;
  readonly kept: Kept;
}

const oneOf = <A>(value: unknown, allowed: ReadonlyArray<A>, fallback: A): A =>
  allowed.includes(value as A) ? (value as A) : fallback;

function decode(raw: Readonly<Record<string, unknown>>): Settings {
  const { listWidth } = raw;
  return {
    enterWhileWorking: oneOf(raw.enterWhileWorking, ["queue", "steer"], "queue"),
    listWidth:
      typeof listWidth === "number" && Number.isInteger(listWidth) && listWidth > 0
        ? listWidth
        : null,
    listHidden: raw.listHidden === true,
    shrinkImages: raw.shrinkImages !== false,
    symbols: oneOf(raw.symbols, ["plain", "nerd"], null),
    colours: oneOf(raw.colours, ["terminal", "dark", "light"], "terminal"),
    bell: raw.bell === true,
    notifications: raw.notifications === true,
    alertNeeds: raw.alertNeeds !== false,
    alertFailed: raw.alertFailed !== false,
    alertDone: raw.alertDone !== false,
    progress: raw.progress !== false,
    editor: typeof raw.editor === "string" ? raw.editor : null,
    updateCheck: raw.updateCheck !== false,
    diffColours: oneOf(raw.diffColours, ["red-green", "blue-orange"], "red-green"),
    diffLayout: oneOf(raw.diffLayout, ["auto", "split", "stacked"], "auto"),
    diffIgnoreWhitespace: raw.diffIgnoreWhitespace === true,
    diffFiles: oneOf(raw.diffFiles, ["some", "open", "closed"], "some"),
  };
}

function parse(text: string | null): Readonly<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function settingsFile(folder?: string): SettingsFile {
  const path = NodePath.join(clientFolders(folder).config, "settings.json");
  const raw = () => {
    try {
      return parse(readText(path));
    } catch {
      return {};
    }
  };
  return {
    kept: keptFiles(folder),
    read: () => decode(raw()),
    write: (settings) => {
      try {
        writeText(path, `${JSON.stringify({ ...raw(), ...settings }, null, 2)}\n`);
        return null;
      } catch (error) {
        return `The settings could not be saved: ${error instanceof Error ? error.message : path}`;
      }
    },
  };
}

/** Settings that last as long as the program, for tests and `--fake`. */
export function settingsInMemory(initial: Partial<Settings> = {}): SettingsFile {
  let current: Settings = { ...DEFAULTS, ...initial };
  return {
    kept: keptInMemory(),
    read: () => current,
    write: (settings) => {
      current = settings;
      return null;
    },
  };
}
