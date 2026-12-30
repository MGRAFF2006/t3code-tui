/** Writes the text of the box in the person's own editor and takes it back. */
// oxlint-disable effecttsgo/node-builtin-import -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { App } from "../types.ts";
import type { Box } from "./box.ts";

/** The shell can lend the screen to another program. It does not offer that to pages yet. */
interface Lends {
  readonly suspend?: <A>(run: () => Promise<A>) => Promise<A>;
}

const run = (command: string, path: string) =>
  new Promise<boolean>((resolve) => {
    // Editors are often set with arguments, `code --wait`, which only a shell reads right.
    const child = NodeChildProcess.spawn("/bin/sh", ["-c", `${command} "$1"`, "sh", path], {
      // Its complaints belong on the screen it draws on. Our own stderr can be a pipe to the parent.
      stdio: ["inherit", "inherit", 1],
    });
    child.once("error", () => resolve(false));
    child.once("exit", (code) => resolve(code === 0));
  });

export function editOutside(app: App, box: Box): (() => void) | null {
  const { suspend } = app as App & Lends;
  if (suspend === undefined) return null;
  return () => {
    const convert = box.rich();
    if (convert === null) return;
    const command = process.env.VISUAL || process.env.EDITOR || "nano";
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-"));
    const path = NodePath.join(folder, "message.md");
    NodeFS.writeFileSync(path, convert.toFile(box.line().document), { mode: 0o600 });
    void suspend(() => run(command, path)).then((worked) => {
      const text = worked ? NodeFS.readFileSync(path, "utf8") : null;
      NodeFS.rmSync(folder, { recursive: true, force: true });
      if (text === null) app.fail(`${command} did not end well. The text is as it was.`);
      else box.change(convert.fromFile(box.line(), text));
    });
  };
}
