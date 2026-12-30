/** Opens addresses and files with the program this machine has for them. Over SSH there is none, so links are copied. */
// oxlint-disable effecttsgo/node-builtin-import, t3code/no-global-process-runtime -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import type { App } from "./types.ts";

const opener = (): string | null => {
  if (process.env.SSH_CONNECTION) return null;
  if (process.platform === "darwin") return "open";
  return process.env.WAYLAND_DISPLAY || process.env.DISPLAY ? "xdg-open" : null;
};

/** Whether something can be opened on the screen this terminal is on. With a file it does so. */
export function openHere(path?: string, app?: App): boolean {
  const command = opener();
  if (command === null || path === undefined || app === undefined) return command !== null;
  const child = NodeChildProcess.spawn(command, [path], { detached: true, stdio: "ignore" });
  child.once("error", () => app.fail(`No viewer was found. The file is ${path}.`));
  child.once("spawn", () => app.say("Opened in the viewer."));
  child.unref();
  return true;
}

/** `more` is said with it once it is open. */
export function browse(app: App, url: string | null, more = ""): void {
  if (url === null || !/^https?:\/\//u.test(url)) {
    app.fail("This address is not known until its machine is connected.");
    return;
  }
  const command = opener();
  if (command === null) {
    app.copy(url, "No browser here, link");
    return;
  }
  const child = NodeChildProcess.spawn(command, [url], { detached: true, stdio: "ignore" });
  child.once("error", () => app.copy(url, "No browser found, link"));
  child.once("spawn", () => app.say(`Opened in the browser. ${more}`.trimEnd()));
  child.unref();
}
