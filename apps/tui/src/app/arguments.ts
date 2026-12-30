/** What stands behind `t3-tui` on the command line. */
import { DEMOS, type Demo, isDemo } from "./demo-names.ts";

/** Does one thing and ends, for scripts, status bars and keys of the desktop. */
export type Command = { readonly kind: "command" } & (
  | { readonly name: "list"; readonly json: boolean }
  /** `text` null: it comes from the standard input. `project` null: that of the folder. */
  | { readonly name: "new"; readonly project: string | null; readonly text: string | null }
  | { readonly name: "send"; readonly thread: string; readonly text: string | null }
  | { readonly name: "run"; readonly task: string }
);

export type Arguments =
  | { readonly kind: "help" }
  | { readonly kind: "version" }
  | { readonly kind: "licenses" }
  | { readonly kind: "wrong"; readonly message: string }
  | Command
  /** Opened from the desktop, where no terminal is there yet. */
  | { readonly kind: "window"; readonly rest: ReadonlyArray<string> }
  | {
      readonly kind: "run";
      /** A thread's ID, or a link. */
      readonly thread: string | null;
      /** As it was given: "." or "../other". */
      readonly folder: string | null;
      readonly pair: string | null;
      readonly demo: Demo | null;
      /** Keys of one's own are left out, so that they can be repaired. */
      readonly usualKeys: boolean;
      /** For screen readers. It stays on until the setting is changed. */
      readonly plain: boolean;
    };

export const HELP = `T3 Code in the terminal

  t3-tui                 opens your threads
  t3-tui THREAD          opens a thread by its ID
  t3-tui LINK            opens the link of a thread, a prompt or a pairing
  t3-tui FOLDER          a new thread in the project of a folder: \`t3-tui .\`
  t3-tui --pair LINK     connects by the link that \`t3 pair\` prints on a machine
  t3-tui --fake          shows made-up threads, to look around without a server
  t3-tui --usual-keys    starts without the keys you gave to actions
  t3-tui --plain         text for screen readers, until you change the setting

For scripts, status bars and keys of your desktop. Each does one thing and ends:
  t3-tui list [--json]             your threads and what they need
  t3-tui new [--in PROJECT] TEXT   starts a thread in this folder's project
  t3-tui send THREAD TEXT          sends a message
  t3-tui run TASK                  runs a scheduled task now
A \`-\` in place of TEXT reads it from the standard input.

  t3-tui update          brings the newest version
  t3-tui --uninstall     removes the program, and your data if you want
  t3-tui --version
  t3-tui --licenses
  t3-tui --help

Inside, ? shows the keys and Ctrl+K finds every thread and command.
Settings of this program are in ~/.config/t3-tui/settings.json.`;

const wrong = (message: string): Arguments => ({ kind: "wrong", message });

const textOf = (words: ReadonlyArray<string>) => (words.join(" ") === "-" ? null : words.join(" "));
/** A careful script writes `--` before a text that it does not know. */
const withoutDashes = (words: ReadonlyArray<string>) =>
  words[0] === "--" ? words.slice(1) : words;

/** Everything after the name of the command, and after its own option, is text: it may begin with a dash. */
function readCommand([name, ...rest]: ReadonlyArray<string>): Arguments | null {
  if (name === "list") {
    const [option, ...more] = rest;
    if (more.length > 0 || (option !== undefined && option !== "--json"))
      return wrong("`t3-tui list` only knows --json.");
    return { kind: "command", name, json: option === "--json" };
  }
  if (name === "new") {
    const isNamed = rest[0] === "--in";
    const project = isNamed ? rest[1] : null;
    const words = withoutDashes(isNamed ? rest.slice(2) : rest);
    if (project === undefined || words.join("").trim() === "")
      return wrong("Write what the agent should do: t3-tui new [--in PROJECT] TEXT");
    return { kind: "command", name, project, text: textOf(words) };
  }
  if (name === "send") {
    const [thread, ...said] = rest;
    const words = withoutDashes(said);
    if (thread === undefined || words.join("").trim() === "")
      return wrong("It needs a thread and a text: t3-tui send THREAD TEXT");
    return { kind: "command", name, thread, text: textOf(words) };
  }
  if (name === "run") {
    const task = rest.join(" ").trim();
    if (task === "") return wrong("Name the scheduled task: t3-tui run TASK");
    return { kind: "command", name, task };
  }
  return null;
}

export function readArguments(given: ReadonlyArray<string>): Arguments {
  if (given[0] === "--window") return { kind: "window", rest: given.slice(1) };
  const command = readCommand(given);
  if (command !== null) return command;
  let folder: string | null = null;
  let thread: string | null = null;
  let pair: string | null = null;
  let demo: Demo | null = null;
  let usualKeys = false;
  let plain = false;
  for (let index = 0; index < given.length; index += 1) {
    const [name, value] = given[index]!.startsWith("--")
      ? given[index]!.split(/=(.*)/su, 2)
      : [given[index]!, undefined];
    if (name === "--help" || name === "-h") return { kind: "help" };
    if (name === "--version" || name === "-v") return { kind: "version" };
    if (name === "--licenses") return { kind: "licenses" };
    if (name === "--usual-keys") usualKeys = true;
    else if (name === "--plain") plain = true;
    else if (name === "--pair") {
      const link = value ?? given[(index += 1)];
      if (!link || !URL.canParse(link))
        return wrong("--pair needs the link that `t3 pair` prints on the other machine.");
      pair = link;
    } else if (name === "--fake") {
      const chosen = value ?? "live";
      if (!isDemo(chosen)) return wrong(`--fake knows ${DEMOS.join(", ")}.`);
      demo = chosen;
    } else if (name?.startsWith("-"))
      return wrong(`There is no option ${name}. \`t3-tui --help\` lists them.`);
    else if (thread !== null || folder !== null)
      return wrong("Only one thread or folder can be opened at the start.");
    else if (/^(?:\.{1,2}$|\.{0,2}\/)/u.test(name!)) folder = name!;
    else thread = name!;
  }
  return { kind: "run", thread, folder, pair, demo, usualKeys, plain };
}
