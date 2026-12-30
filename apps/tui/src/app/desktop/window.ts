/** `--window LINK`: the desktop starts it without a terminal, so it opens one and runs in there. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- starts another program, before anything else is loaded
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { installedCommand } from "../../update.ts";
import { COMMAND } from "../../name.ts";

/** What stands between the name of a terminal and the command it should run. */
const TERMINALS: ReadonlyArray<readonly [name: string, ...before: ReadonlyArray<string>]> = [
  // What the person chose for their whole desktop.
  ["xdg-terminal-exec"],
  ["ghostty", "-e"],
  ["kitty"],
  ["foot"],
  ["footclient"],
  ["alacritty", "-e"],
  ["wezterm", "start", "--"],
  ["ptyxis", "--"],
  ["kgx", "--"],
  ["gnome-terminal", "--"],
  ["konsole", "-e"],
  ["xfce4-terminal", "-x"],
  ["x-terminal-emulator", "-e"],
  ["xterm", "-e"],
];

/** Where a program is on the PATH. */
export function programPath(name: string): string | null {
  if (name.includes("/")) return NodeFS.existsSync(name) ? name : null;
  for (const folder of (process.env.PATH ?? "").split(":")) {
    const path = NodePath.join(folder, name);
    try {
      NodeFS.accessSync(path, NodeFS.constants.X_OK);
      if (folder !== "" && NodeFS.statSync(path).isFile()) return path;
    } catch {
      // It is in another one, or nowhere.
    }
  }
  return null;
}

/** The terminal a new window opens in, with what stands before the command. `TERMINAL` is how one is chosen. */
export function newTerminal(): ReadonlyArray<string> | null {
  const own = process.env.TERMINAL?.trim();
  if (own && programPath(own) === null)
    console.error(`${own}, which TERMINAL names, is not on the PATH. Another terminal opens.`);
  else if (own) {
    const known = TERMINALS.find(([name]) => name === NodePath.basename(own));
    return known ? [own, ...known.slice(1)] : [own, "-e"];
  }
  return (
    TERMINALS.find(
      ([name]) =>
        programPath(name) !== null &&
        // They only know Wayland, and a session of X11 can have them installed too.
        (!name.startsWith("foot") || Boolean(process.env.WAYLAND_DISPLAY)),
    ) ?? null
  );
}

/** The exit code. */
export function openWindow(rest: ReadonlyArray<string>): number {
  const program = installedCommand();
  if (program === null) {
    console.error("This runs from source, which no window can start.");
    return 1;
  }
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    console.error(
      `There is no desktop here that could show a window. Start \`${COMMAND}\` without --window.`,
    );
    return 1;
  }
  const terminal = newTerminal();
  if (terminal === null) {
    console.error("No terminal was found. Name yours in the variable TERMINAL.");
    return 1;
  }
  const [name, ...before] = terminal;
  const child = NodeChildProcess.spawn(name!, [...before, program, ...rest], {
    detached: true,
    stdio: "ignore",
  });
  child.once("error", (error) => console.error(`${name} did not start: ${error.message}`));
  child.unref();
  return 0;
}
