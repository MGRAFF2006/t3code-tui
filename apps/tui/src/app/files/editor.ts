/** Lends the screen to the person's own editor for one text. */
// oxlint-disable effecttsgo/node-builtin-import -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { App } from "../types.ts";

export const editorCommand = () => process.env.VISUAL || process.env.EDITOR || "nano";

/** Most editors of the terminal take the line this way. Others would take it for a file. */
const TAKES_LINE = /^(?:\S*\/)?(?:n?vim?|vim\.\w+|nano|micro|emacs(?:client)?|kak|joe|mcedit|ne)$/u;

const run = (command: string, path: string, line: number) =>
  new Promise<boolean>((resolve) => {
    const at = TAKES_LINE.test(command.split(" ")[0]!) ? `+${line} ` : "";
    // Editors are often set with arguments, `code --wait`, which only a shell reads right.
    const child = NodeChildProcess.spawn("/bin/sh", ["-c", `${command} ${at}"$1"`, "sh", path], {
      // Its complaints belong on the screen it draws on. Our own stderr can be a pipe to the parent.
      stdio: ["inherit", "inherit", 1],
    });
    child.once("error", () => resolve(false));
    child.once("exit", (code) => resolve(code === 0));
  });

/** The text as the editor left it, or null when the editor did not end well. */
export async function editText(
  app: App,
  file: { readonly name: string; readonly text: string; readonly line: number },
): Promise<string | null> {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-"));
  // The name stays, because editors know the language by it.
  const path = NodePath.join(folder, NodePath.basename(file.name));
  try {
    NodeFS.writeFileSync(path, file.text, { mode: 0o600 });
    const worked = await app.suspend(() => run(editorCommand(), path, file.line));
    return worked ? NodeFS.readFileSync(path, "utf8") : null;
  } finally {
    NodeFS.rmSync(folder, { recursive: true, force: true });
  }
}
