/** Lends the screen to the person's own editor for one text. */
// oxlint-disable effecttsgo/node-builtin-import -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { App } from "../types.ts";

export const editorCommand = () => process.env.VISUAL || process.env.EDITOR || "nano";

/** `nano` for `/usr/bin/nano -w`, for a sentence. */
export const editorName = () => {
  const [program = "The editor"] = editorCommand().trim().split(/\s+/u);
  return program.split("/").at(-1) || "The editor";
};

/** Most editors of the terminal take the line this way. Others would take it for a file. */
const TAKES_LINE = /^(?:\S*\/)?(?:n?vim?|vim\.\w+|nano|micro|emacs(?:client)?|kak|joe|mcedit|ne)$/u;

/** Whoever ends an editor with an error, as `:cq` does, does not want the text. A signal is nobody's wish. */
type Ending = "well" | "with an error" | "killed";

const run = (command: string, path: string, line: number) =>
  new Promise<Ending>((resolve) => {
    const at = TAKES_LINE.test(command.split(" ")[0]!) ? `+${line} ` : "";
    // Editors are often set with arguments, `code --wait`, which only a shell reads right.
    const child = NodeChildProcess.spawn("/bin/sh", ["-c", `${command} ${at}"$1"`, "sh", path], {
      // Its complaints belong on the screen it draws on. Our own stderr can be a pipe to the parent.
      stdio: ["inherit", "inherit", 1],
    });
    child.once("error", () => resolve("with an error"));
    child.once("exit", (code, signal) =>
      // A shell in between tells of a signal by a number above 128.
      resolve(code === 0 ? "well" : signal !== null || code! > 128 ? "killed" : "with an error"),
    );
  });

const readIfThere = (path: string) =>
  NodeFS.existsSync(path) ? NodeFS.readFileSync(path, "utf8") : null;

/** The text as the editor left it, or null when the editor did not end well. */
export async function editText(
  app: App,
  file: { readonly name: string; readonly text: string; readonly line: number },
  /** The editor was killed, and this is what it had written until then. */
  rescued: (text: string) => void = () => {},
): Promise<string | null> {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-"));
  // The name stays, because editors know the language by it.
  const path = NodePath.join(folder, NodePath.basename(file.name));
  try {
    NodeFS.writeFileSync(path, file.text, { mode: 0o600 });
    const ending = await app.suspend(() => run(editorCommand(), path, file.line));
    if (ending === "well") return NodeFS.readFileSync(path, "utf8");
    // nano takes a signal as an error of its own, but leaves what was not saved yet beside the file.
    const left = readIfThere(`${path}.save`) ?? (ending === "killed" ? readIfThere(path) : null);
    if (left !== null && left !== file.text) rescued(left);
    return null;
  } finally {
    NodeFS.rmSync(folder, { recursive: true, force: true });
  }
}
