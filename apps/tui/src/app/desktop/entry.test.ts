// oxlint-disable effecttsgo/node-builtin-import -- a desktop of its own in a folder that is removed
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import {
  giveLinksBack,
  linkProgram,
  readEntry,
  removeEntry,
  renewEntry,
  takeLinks,
  writeEntry,
} from "./entry.ts";

/** What `xdg-mime` does with one kind of link, in the list where it really keeps it. */
const XDG_MIME = `#!/bin/sh
list="$XDG_CONFIG_HOME/mimeapps.list"
if [ "$1" = query ]; then sed -n 's/^x-scheme-handler.t3code=//p' "$list"; exit; fi
printf '[Default Applications]\\n%s=%s\\n' "$3" "$2" > "$list"
`;
let home = "";
const list = () => NodeFS.readFileSync(NodePath.join(home, "mimeapps.list"), "utf8");
const own = "/opt/t3-tui";

beforeEach(() => {
  home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-desktop-"));
  NodeFS.mkdirSync(NodePath.join(home, "applications"));
  NodeFS.writeFileSync(NodePath.join(home, "xdg-mime"), XDG_MIME, { mode: 0o755 });
  NodeFS.writeFileSync(
    NodePath.join(home, "applications/t3code.desktop"),
    "[Desktop Entry]\nName=T3 Code\n",
  );
  NodeFS.writeFileSync(
    NodePath.join(home, "mimeapps.list"),
    "[Default Applications]\nx-scheme-handler/t3code=t3code.desktop\n",
  );
  vi.stubEnv("XDG_DATA_HOME", home);
  vi.stubEnv("XDG_CONFIG_HOME", home);
  vi.stubEnv("PATH", `${home}:/usr/bin:/bin`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  NodeFS.rmSync(home, { recursive: true });
});

it("takes no links with an entry in the menu alone", async () => {
  await writeEntry(own, null);
  expect(
    NodeFS.readFileSync(NodePath.join(home, "applications/t3-tui.desktop"), "utf8"),
  ).not.toContain("x-scheme-handler");
  expect(await linkProgram()).toEqual({ id: "t3code.desktop", name: "T3 Code" });
});

it("gives the links back to the program that had them, also when it is removed", async () => {
  for (const leave of [() => giveLinksBack(own), removeEntry]) {
    expect(await takeLinks(own)).toBe(true);
    // A second time it still knows who had them.
    expect(await takeLinks(own)).toBe(true);
    expect((await linkProgram())?.id).toBe("t3-tui.desktop");
    expect(readEntry()?.links).toEqual({ before: "t3code.desktop" });
    await leave();
    expect((await linkProgram())?.id).toBe("t3code.desktop");
  }
  expect(readEntry()).toBe(null);
});

it("leaves nothing behind when nobody had the links, and nothing to one that took them since", async () => {
  NodeFS.writeFileSync(
    NodePath.join(home, "mimeapps.list"),
    "[Default Applications]\ntext/html=a.desktop\n",
  );
  await takeLinks(own);
  NodeFS.appendFileSync(NodePath.join(home, "mimeapps.list"), "text/html=a.desktop\n");
  await removeEntry();
  expect(list()).toBe("[Default Applications]\ntext/html=a.desktop\n");
  await takeLinks(own);
  const taken = "[Default Applications]\nx-scheme-handler/t3code=t3code.desktop\n";
  NodeFS.writeFileSync(NodePath.join(home, "mimeapps.list"), taken);
  await removeEntry();
  expect(list()).toBe(taken);
});

it("keeps the links when the program has another name after an update, and leaves the entry of another installation", async () => {
  const path = NodePath.join(home, "applications/t3-tui.desktop");
  const text = () => NodeFS.readFileSync(path, "utf8");
  await takeLinks("/opt/t3-tui");
  await renewEntry("/opt/other");
  expect(text()).toContain("\nExec=/opt/other --window %u\n");
  expect(readEntry()?.links).toEqual({ before: "t3code.desktop" });
  await renewEntry("/home/else/other");
  expect(text()).toContain("\nExec=/opt/other --window %u\n");
});
