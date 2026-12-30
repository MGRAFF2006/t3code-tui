/** What stands behind `t3-tui` on the command line. */
import { DEMOS, type Demo, isDemo } from "./demo-names.ts";

export type Arguments =
  | { readonly kind: "help" }
  | { readonly kind: "version" }
  | { readonly kind: "licenses" }
  | { readonly kind: "wrong"; readonly message: string }
  | {
      readonly kind: "run";
      /** A thread's ID or a link to it. */
      readonly thread: string | null;
      readonly pair: string | null;
      readonly demo: Demo | null;
      /** Keys of one's own are left out, so that they can be repaired. */
      readonly usualKeys: boolean;
      /** For screen readers. It stays on until the setting is changed. */
      readonly plain: boolean;
    };

export const HELP = `T3 Code in the terminal

  t3-tui                 opens your threads
  t3-tui THREAD          opens a thread, by its link or its ID
  t3-tui LINK            opens a prompt link with its text in the box
  t3-tui --pair LINK     connects to another machine. \`t3 pair\` prints the link there
  t3-tui --fake          shows made-up threads, without a server (${DEMOS.map(
    (name) => `--fake=${name}`,
  )
    .slice(1, 4)
    .join(", ")})
  t3-tui --usual-keys    starts without the keys you gave to actions
  t3-tui --plain         text for screen readers, until you change the setting. Tried with
                         Orca's log, not yet by a person who uses a screen reader
  t3-tui update          brings the newest version
  t3-tui --uninstall     removes the program, and your data if you want
  t3-tui --version
  t3-tui --licenses
  t3-tui --help

Inside, ? shows the keys and Ctrl+K finds every thread and command.
Settings of this program are in ~/.config/t3-tui/settings.json.`;

const wrong = (message: string): Arguments => ({ kind: "wrong", message });

export function readArguments(given: ReadonlyArray<string>): Arguments {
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
    else if (thread !== null) return wrong("Only one thread can be opened at the start.");
    else thread = name!;
  }
  return { kind: "run", thread, pair, demo, usualKeys, plain };
}
