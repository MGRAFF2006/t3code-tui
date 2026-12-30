/**
 * Why the program ended when nobody asked it to. The screen it had may be gone with it, as in a window of tmux that
 * closes with its program, so the reason also stands in a file.
 */
// oxlint-disable effecttsgo/global-console, effecttsgo/node-builtin-import, effecttsgo/global-date -- no Effect in this layer
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { privateFolder, writeText } from "../client/files.ts";
import { outlivesRejections } from "../term/lifecycle.ts";
import { plainly, withoutSecrets } from "../client/secrets.ts";
import { COMMAND, NAME } from "../name.ts";

const MOST = 40_000;

/** Addresses and anything as long as a token stay out of it. */
const masked = (text: string) =>
  plainly(withoutSecrets(text.replace(/\w+:\/\/\S+|[^\s/\\]{24,}/gu, "(left out)")));

export function reasonText(cause: unknown, version: string, at: number): string {
  const head = `${new Date(at).toISOString()} ${COMMAND} ${version}, process ${process.pid}`;
  if (!(cause instanceof Error)) return `${head}\n${masked(String(cause))}\n\n`;
  const calls = (cause.stack ?? "")
    .split("\n")
    .filter((line) => line.trimStart().startsWith("at "))
    .map((line) => plainly(withoutSecrets(line)));
  return [head, `${masked(cause.name)}: ${masked(cause.message)}`, ...calls, "", ""].join("\n");
}

/** Returns the file, or null when it could not be written. */
export function keepReason(folder: string, text: string): string | null {
  const file = NodePath.join(folder, "ended.txt");
  try {
    privateFolder(folder);
    const before = NodeFS.existsSync(file) ? NodeFS.readFileSync(file, "utf8") : "";
    NodeFS.writeFileSync(file, `${before}${text}`.slice(-MOST), { mode: 0o600 });
    // The mode above only counts for a new file.
    NodeFS.chmodSync(file, 0o600);
    return file;
  } catch {
    return null;
  }
}

/** A mistake that did not end the program. Returns where it stands, with `~` for the home folder, or null. */
export function keepMistake(folder: string, version: string, cause: unknown): string | null {
  const file = NodePath.join(folder, "last-crash.txt");
  try {
    writeText(file, reasonText(cause, version, Date.now()));
    return file.replace(NodeOS.homedir(), "~");
  } catch {
    return null;
  }
}

/** Call it before the terminal is opened: whoever listens first is asked first, and the terminal ends the program. */
export function keepLastWords(folder: string, version: string): void {
  let words: string | null = null;
  const note = (cause: unknown) => {
    process.exitCode = 1;
    const file = keepReason(folder, reasonText(cause, version, Date.now()));
    words = `${NAME} ended because of a mistake in this client. What you typed is safe.${file === null ? "" : `\nWhy stands in ${file}`}`;
  };
  process.on("uncaughtException", note);
  process.on("unhandledRejection", (cause) => {
    if (!outlivesRejections()) note(cause);
  });
  process.on("exit", (code) => {
    if (words !== null) console.error(words);
    else if (code !== 0)
      keepReason(
        folder,
        reasonText(
          `It ended with ${code}: its terminal closed or it was told to.`,
          version,
          Date.now(),
        ),
      );
  });
}
