// oxlint-disable effecttsgo/node-builtin-import -- small local programs around the terminal
import * as NodeChildProcess from "node:child_process";
import type { Env, TmuxFacts } from "./capabilities.ts";

const PATIENCE = 2_000;

/** Runs a program with some input. Resolves to its output, or null if it is missing, fails or hangs. */
function run(
  command: string,
  args: ReadonlyArray<string>,
  input: string | null,
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = NodeChildProcess.spawn(command, args, {
      stdio: [input === null ? "ignore" : "pipe", input === null ? "pipe" : "ignore", "ignore"],
      timeout: PATIENCE,
    });
    let output = "";
    child.stdout?.setEncoding("utf8").on("data", (text: string) => (output += text));
    child.on("error", () => resolve(null));
    child.on("close", (code) => resolve(code === 0 ? output : null));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

const FACTS = [
  "version",
  "allow-passthrough",
  "set-clipboard",
  "extended-keys",
  "focus-events",
  "client_termfeatures",
  "client_termtype",
  "client_termname",
];

/** Terminals that follow xterm's way for such keys, which is the only one tmux uses. Kitty and Alacritty do not. */
const EXTENDED_KEYS = /^(?:XTerm|ghostty|foot|WezTerm|iTerm2|mintty)/i;

/** Only works on the machine where tmux runs, which is where its answers are needed. */
export async function askTmux(env: Env): Promise<TmuxFacts | null> {
  if (!env.TMUX) return null;
  const format = FACTS.map((name) => `#{${name}}`).join("\t");
  const pane = env.TMUX_PANE ? ["-t", env.TMUX_PANE] : [];
  const answer = await run("tmux", ["display-message", "-p", ...pane, format], null);
  if (answer === null) return null;
  const [version = "", passthrough, clipboard, extended, focus, list = "", type = "", name = ""] =
    answer.replace(/\n$/, "").split("\t");
  const features = list.split(",").filter(Boolean);
  return {
    version,
    passthrough: passthrough === "on" || passthrough === "all",
    clipboard: clipboard !== "off" && features.includes("clipboard"),
    extendedKeys:
      (extended === "on" || extended === "always") &&
      features.includes("extkeys") &&
      EXTENDED_KEYS.test(type),
    focusEvents: focus === "on" || focus === "1",
    features,
    outside: type || name,
  };
}

/**
 * Whether the Backspace key of this terminal sends DEL, as the terminal driver was told, also over SSH. Then the other
 * code, which is also Ctrl+H, can only be Ctrl+Backspace.
 */
export const backspaceIsDelete = async () =>
  /\berase = \^\?;/.test((await run("sh", ["-c", "stty -a </dev/tty"], null)) ?? "");

/** Hands text to tmux, which keeps it as a paste buffer and passes it to the terminal outside. */
export const copyWithTmux = async (text: string) =>
  (await run("tmux", ["load-buffer", "-w", "-"], text)) !== null;

const MAC_SCRIPT = `on run argv
display notification (item 2 of argv) with title (item 1 of argv)
end run`;

/** The texts are arguments, never part of the script. */
export const notifyWithMac = (title: string, body: string) =>
  void run("osascript", ["-e", MAC_SCRIPT, "--", title, body], null);

/** Over SSH the clipboard of this machine is the wrong one. */
function clipboardProgram(env: Env): ReadonlyArray<ReadonlyArray<string>> {
  if (env.SSH_CONNECTION || env.SSH_TTY || env.SSH_CLIENT) return [];
  // oxlint-disable-next-line t3code/no-global-process-runtime -- no Effect in this layer
  if (process.platform === "darwin") return [["pbcopy"]];
  if (env.WSL_DISTRO_NAME) return [["clip.exe"]];
  if (env.WAYLAND_DISPLAY) return [["wl-copy"]];
  if (env.DISPLAY)
    return [
      ["xclip", "-selection", "clipboard"],
      ["xsel", "--clipboard", "--input"],
    ];
  return [];
}

export async function copyWithSystem(env: Env, text: string): Promise<boolean> {
  for (const [command, ...args] of clipboardProgram(env))
    if ((await run(command!, args, text)) !== null) return true;
  return false;
}
