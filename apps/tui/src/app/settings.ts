/** What belongs to this terminal client alone, in ~/.config/t3-tui/settings.json. Unknown entries are kept. */
// oxlint-disable effecttsgo/node-builtin-import -- read before anything heavy loads
import * as NodePath from "node:path";
import { clientFolders, readText, writeText } from "../client/files.ts";
import { isPalette } from "./colours.ts";
import { type Kept, keptFiles, keptInMemory } from "./kept.ts";

/** What a row of the thread list says behind its title, in this order. */
export const COLUMNS = ["state", "project", "machine", "branch", "pull", "model", "age"] as const;
export type ListColumn = (typeof COLUMNS)[number];

/** What can ask first and need not. Everything else that cannot be taken back always asks. */
export const ASKS = ["delete", "closeTerminal", "archive", "unpin"] as const;
export type Asks = (typeof ASKS)[number];

export interface Settings {
  /** Keys the person gave to actions, by the id of the action. Each takes the place of its usual ones. */
  readonly keys: Readonly<Record<string, string>>;
  /** They do not hold while the program runs, `--usual-keys`. Never saved. */
  readonly keysRest: boolean;
  readonly askBefore: ReadonlyArray<Asks>;
  /** How often its key has to be pressed. */
  readonly quits: "once" | "twice";
  /** Reading stops at a width that is good to read, or takes all there is. */
  readonly textWidth: "good" | "all";
  /** Where the accent and the state colours come from, see colours.ts. */
  readonly palette: string;
  /** What stands back: times, projects, hints. */
  readonly quietText: "normal" | "stronger";
  readonly clock: "24" | "12";
  /** Whether a usage limit says what is used of it or what is left. */
  readonly limits: "used" | "left";
  /** Where a link to a pull request leads. */
  readonly pullLinks: "here" | "browser";
  readonly listColumns: ReadonlyArray<ListColumn>;
  /** Pinned ones keep their own order. `created`: the newest first. */
  readonly listOrder: "changed" | "created";
  /** How the threads that are neither snoozed nor settled stand together. */
  readonly listParts: "none" | "working" | "project";
  /** Threads with one of these tags leave the list for a fold, unless they need somebody. */
  readonly hiddenTags: ReadonlyArray<string>;
  /** Which calls of the agent stand in the conversation. What runs or waits always does. */
  readonly toolCalls: "all" | "failed" | "none";
  /** `folded`: updates in the background that newer ones replaced go into the fold of their turn. */
  readonly backgroundUpdates: "shown" | "folded";
  readonly formulas: "source" | "unicode";
  /** Where a thread opens when nothing in it is new. `mine`: at the last message of the person. */
  readonly openAt: "end" | "mine";
  /** `line`: Enter makes a new line in the box of a thread, and Ctrl+S sends. */
  readonly enterInBox: "send" | "line";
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
  /** Subagents and side chats, and what a turn changed: beside the conversation where there is room. */
  readonly children: "place" | "beside";
  readonly turnChanges: "closed" | "beside";
  /** Text for screen readers in place of columns, rules and symbols. */
  readonly plain: boolean;
  /** Mail addresses, keys and the like stand as dots on the screen. */
  readonly broadcast: boolean;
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
  /** The program of shells opened here, by name or path. null: the usual one of their machine. */
  readonly terminalShell: string | null;
  readonly terminalFolder: "thread" | "project";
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
  keys: {},
  keysRest: false,
  askBefore: ["delete", "closeTerminal"],
  quits: "once",
  textWidth: "good",
  palette: "terminal",
  quietText: "normal",
  clock: "24",
  limits: "used",
  pullLinks: "here",
  listColumns: ["state", "project", "machine", "age"],
  listOrder: "changed",
  listParts: "working",
  hiddenTags: [],
  toolCalls: "all",
  backgroundUpdates: "shown",
  formulas: "source",
  openAt: "end",
  enterInBox: "send",
  enterWhileWorking: "queue",
  listWidth: null,
  listHidden: false,
  shrinkImages: true,
  symbols: null,
  colours: "terminal",
  children: "place",
  turnChanges: "closed",
  plain: false,
  broadcast: false,
  bell: false,
  notifications: false,
  alertNeeds: true,
  alertFailed: true,
  alertDone: true,
  progress: true,
  editor: null,
  terminalShell: null,
  terminalFolder: "thread",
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
  /** The file was there and could not be read. */
  readonly problem: string | null;
}

const oneOf = <A>(value: unknown, allowed: ReadonlyArray<A>, fallback: A): A =>
  allowed.includes(value as A) ? (value as A) : fallback;

function decode(raw: Readonly<Record<string, unknown>>): Settings {
  const { listWidth, keys } = raw;
  return {
    keys:
      typeof keys === "object" && keys !== null && !Array.isArray(keys)
        ? Object.fromEntries(
            Object.entries(keys).filter(
              (each): each is [string, string] => typeof each[1] === "string",
            ),
          )
        : {},
    keysRest: false,
    askBefore: Array.isArray(raw.askBefore)
      ? ASKS.filter((what) => (raw.askBefore as ReadonlyArray<unknown>).includes(what))
      : DEFAULTS.askBefore,
    quits: oneOf(raw.quits, ["once", "twice"], "once"),
    textWidth: oneOf(raw.textWidth, ["good", "all"], "good"),
    palette: isPalette(raw.palette) ? raw.palette : DEFAULTS.palette,
    quietText: oneOf(raw.quietText, ["normal", "stronger"], "normal"),
    clock: oneOf(raw.clock, ["24", "12"], "24"),
    limits: oneOf(raw.limits, ["used", "left"], "used"),
    pullLinks: oneOf(raw.pullLinks, ["here", "browser"], "here"),
    listColumns: Array.isArray(raw.listColumns)
      ? COLUMNS.filter((column) => (raw.listColumns as ReadonlyArray<unknown>).includes(column))
      : DEFAULTS.listColumns,
    listOrder: oneOf(raw.listOrder, ["changed", "created"], "changed"),
    listParts: oneOf(raw.listParts, ["working", "none", "project"], "working"),
    hiddenTags: Array.isArray(raw.hiddenTags)
      ? raw.hiddenTags.filter((tag): tag is string => typeof tag === "string")
      : [],
    backgroundUpdates: oneOf(raw.backgroundUpdates, ["shown", "folded"], "shown"),
    formulas: oneOf(raw.formulas, ["source", "unicode"], "source"),
    toolCalls: oneOf(raw.toolCalls, ["all", "failed", "none"], "all"),
    openAt: oneOf(raw.openAt, ["end", "mine"], "end"),
    enterInBox: oneOf(raw.enterInBox, ["send", "line"], "send"),
    enterWhileWorking: oneOf(raw.enterWhileWorking, ["queue", "steer"], "queue"),
    listWidth:
      typeof listWidth === "number" && Number.isInteger(listWidth) && listWidth > 0
        ? listWidth
        : null,
    listHidden: raw.listHidden === true,
    shrinkImages: raw.shrinkImages !== false,
    symbols: oneOf(raw.symbols, ["plain", "nerd"], null),
    colours: oneOf(raw.colours, ["terminal", "dark", "light"], "terminal"),
    children: oneOf(raw.children, ["place", "beside"], "place"),
    turnChanges: oneOf(raw.turnChanges, ["closed", "beside"], "closed"),
    plain: raw.plain === true,
    broadcast: raw.broadcast === true,
    bell: raw.bell === true,
    notifications: raw.notifications === true,
    alertNeeds: raw.alertNeeds !== false,
    alertFailed: raw.alertFailed !== false,
    alertDone: raw.alertDone !== false,
    progress: raw.progress !== false,
    editor: typeof raw.editor === "string" ? raw.editor : null,
    terminalShell:
      typeof raw.terminalShell === "string" && raw.terminalShell.trim() !== ""
        ? raw.terminalShell
        : null,
    terminalFolder: oneOf(raw.terminalFolder, ["thread", "project"], "thread"),
    updateCheck: raw.updateCheck !== false,
    diffColours: oneOf(raw.diffColours, ["red-green", "blue-orange"], "red-green"),
    diffLayout: oneOf(raw.diffLayout, ["auto", "split", "stacked"], "auto"),
    diffIgnoreWhitespace: raw.diffIgnoreWhitespace === true,
    diffFiles: oneOf(raw.diffFiles, ["some", "open", "closed"], "some"),
  };
}

/** null: there is something else in it than settings. */
function parse(text: string | null): Readonly<Record<string, unknown>> | null {
  if (text === null || text.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function settingsFile(folder?: string, keysRest = false): SettingsFile {
  const path = NodePath.join(clientFolders(folder).config, "settings.json");
  const text = () => {
    try {
      return readText(path);
    } catch {
      return null;
    }
  };
  const first = parse(text());
  return {
    kept: keptFiles(folder),
    problem: first === null ? "settings.json cannot be read. The usual settings hold." : null,
    read: () => ({ ...decode(parse(text()) ?? {}), keysRest }),
    write: ({ keysRest: _, ...settings }) => {
      try {
        const before = text();
        const raw = parse(before);
        if (raw === null && before !== null)
          writeText(path.replace(/\.json$/u, ".broken.json"), before);
        writeText(path, `${JSON.stringify({ ...raw, ...settings }, null, 2)}\n`);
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
    problem: null,
    read: () => current,
    write: (settings) => {
      current = settings;
      return null;
    },
  };
}
