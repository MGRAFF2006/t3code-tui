/** Opens an address in the browser of this machine. Over SSH there is none, so the link goes to the clipboard. */
// oxlint-disable effecttsgo/node-builtin-import, t3code/no-global-process-runtime -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import type { App } from "../types.ts";

const openerHere = (): string | null => {
  if (process.env.SSH_CONNECTION) return null;
  if (process.platform === "darwin") return "open";
  return process.env.WAYLAND_DISPLAY || process.env.DISPLAY ? "xdg-open" : null;
};

export function browse(app: App, url: string | null): void {
  if (url === null || !/^https?:\/\//u.test(url)) {
    app.fail("The address of this thread is not known until its machine is connected.");
    return;
  }
  const command = openerHere();
  if (command === null) {
    app.copy(url, "Link");
    return;
  }
  const child = NodeChildProcess.spawn(command, [url], { detached: true, stdio: "ignore" });
  child.once("error", () => app.copy(url, "No browser found, link"));
  child.once("spawn", () => app.say("Opened in the browser."));
  child.unref();
}
