/** Lends the screen to the person's own editor for one text. */
// oxlint-disable effecttsgo/node-builtin-import -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import type { App } from "../types.ts";
import { placeFor } from "./rescue.ts";
import type { Opened } from "./unsaved.ts";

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

const run = (command: string, path: string, line: number, started: (pid: number) => void) =>
  new Promise<Ending>((resolve) => {
    const at = TAKES_LINE.test(command.split(" ")[0]!) ? `+${line} ` : "";
    // Editors are often set with arguments, `code --wait`, which only a shell reads right.
    const child = NodeChildProcess.spawn("/bin/sh", ["-c", `${command} ${at}"$1"`, "sh", path], {
      // Its complaints belong on the screen it draws on. Our own stderr can be a pipe to the parent.
      stdio: ["inherit", "inherit", 1],
    });
    if (child.pid !== undefined) started(child.pid);
    child.once("error", () => resolve("with an error"));
    child.once("exit", (code, signal) =>
      // A shell in between tells of a signal by a number above 128.
      resolve(code === 0 ? "well" : signal !== null || code! > 128 ? "killed" : "with an error"),
    );
  });

/** The text as the editor left it, or null when the editor did not end well. */
export async function editText(
  app: App,
  file: {
    readonly name: string;
    readonly text: string;
    readonly line: number;
    /** Whose text it is, so that it is found again when this client is ended meanwhile. */
    readonly opened?: Opened;
  },
  /** The editor was killed, and this is what it had written until then. */
  rescued: (text: string) => void = () => {},
): Promise<string | null> {
  const place = placeFor(app, file.name, file.text, file.opened ?? null);
  try {
    const ending = await app.suspend(() =>
      run(editorCommand(), place.path, file.line, place.started),
    );
    if (ending === "well") return NodeFS.readFileSync(place.path, "utf8");
    const left = place.left(ending === "killed");
    if (left !== null && left !== file.text) rescued(left);
    return null;
  } finally {
    place.clear();
  }
}
