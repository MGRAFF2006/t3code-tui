/** Pictures on their way into a message: a pasted or dropped path, or the clipboard of this machine. */
// oxlint-disable effecttsgo/node-builtin-import, t3code/no-global-process-runtime -- the clipboard of this machine, outside of any Effect runtime
import { whenBack } from "./came-late.ts";
import type { FileDesk } from "./types.ts";
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const IMAGE = /\.(?:png|jpe?g|gif|webp)$/iu;
const LONGEST_PATH = 1_000;
const MOST_BYTES = 32 * 1024 * 1024;
const WAIT_MS = 3_000;

/** Terminals paste a dropped file as its path: plain, in quotes, with backslashes or as an address. */
export function pastedImage(text: string): string | null {
  const given = text.trim();
  if (given.length > LONGEST_PATH || given.includes("\n")) return null;
  const bare = /^(['"]).*\1$/u.test(given) ? given.slice(1, -1) : given.replace(/\\(.)/gu, "$1");
  if (!IMAGE.test(bare)) return null;
  if (bare.startsWith("file://"))
    try {
      return NodeURL.fileURLToPath(bare);
    } catch {
      return null;
    }
  if (bare.startsWith("~/")) return NodePath.join(NodeOS.homedir(), bare.slice(2));
  return NodePath.isAbsolute(bare) ? bare : null;
}

const READERS: ReadonlyArray<{
  readonly here: () => boolean;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}> = [
  {
    here: () => Boolean(process.env.WAYLAND_DISPLAY),
    command: "wl-paste",
    args: ["--no-newline", "--type", "image/png"],
  },
  {
    here: () => Boolean(process.env.DISPLAY),
    command: "xclip",
    args: ["-selection", "clipboard", "-target", "image/png", "-out"],
  },
  { here: () => process.platform === "darwin", command: "pngpaste", args: ["-"] },
];

const read = (command: string, args: ReadonlyArray<string>) =>
  new Promise<Uint8Array | null>((resolve) => {
    NodeChildProcess.execFile(
      command,
      [...args],
      { encoding: "buffer", maxBuffer: MOST_BYTES, timeout: WAIT_MS },
      (error, output) => {
        const isPng = output.length > 8 && output.subarray(1, 4).toString("latin1") === "PNG";
        resolve(error === null && isPng ? output : null);
      },
    );
  });

/** Over SSH this would be the clipboard of the wrong machine, so nothing is read there. */
export async function clipboardImage(): Promise<Uint8Array | null> {
  if (process.env.SSH_CONNECTION) return null;
  for (const { here, command, args } of READERS) {
    if (!here()) continue;
    const found = await read(command, args);
    if (found !== null) return found;
  }
  return null;
}

/** The picture in the clipboard goes into the message. */
export function pasteImage(desk: FileDesk): void {
  const { app, box, go } = desk;
  const { isHere, isSameBox } = whenBack(desk);
  void clipboardImage().then((bytes) => {
    if (bytes === null) {
      app.fail(
        process.env.SSH_CONNECTION
          ? "Images in the clipboard do not arrive over SSH. Paste the path of a file instead."
          : "There is no image in the clipboard.",
      );
      return;
    }
    if (!isSameBox()) return app.fail("The image was not attached, because you went on.");
    if (isHere()) go("write");
    void box.attach({ name: "clipboard.png", bytes });
  });
}
