/** Keeps a copy of a file on the machine this program runs on. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- plain files, outside of any Effect runtime
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { Failure, Result, ThreadRef } from "../../client/types.ts";
import { type Content, saveFile } from "../save-file.ts";
import type { App } from "../types.ts";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const short = (path: string) => path.replace(`${NodeOS.homedir()}/`, "~/");

/** The person's folder for such things, if there is one. */
function suggested(name: string): string {
  const downloads = NodePath.join(NodeOS.homedir(), "Downloads");
  return short(NodePath.join(NodeFS.existsSync(downloads) ? downloads : NodeOS.homedir(), name));
}

async function contentOf(
  app: App,
  ref: ThreadRef,
  path: string,
): Promise<{ readonly ok: true; readonly content: Content } | Failure> {
  const address = await app.client.fileAddress(ref, path, "keep");
  if (!address.ok) return address;
  const response = await fetch(address.url, { redirect: "error" });
  if (!response.ok || response.body === null)
    return { ok: false, message: `${nameOf(path)} could not be loaded.` };
  return { ok: true, content: response.body };
}

async function load(
  app: App,
  ref: ThreadRef,
  path: string,
  to: { readonly path: string; readonly replace: boolean },
  bytes: Uint8Array | null,
): Promise<Result> {
  try {
    const found =
      bytes === null ? await contentOf(app, ref, path) : ({ ok: true, content: bytes } as const);
    if (!found.ok) return found;
    return (await saveFile(to.path, found.content, to))
      ? { ok: true }
      : { ok: false, message: `${short(to.path)} is there meanwhile, so nothing was saved.` };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    return { ok: false, message: `The copy could not be saved. ${reason}`.trim() };
  }
}

export function saveCopy(app: App, ref: ThreadRef, path: string, bytes: Uint8Array | null): void {
  const save = (to: string, replace: boolean) =>
    app.enter(() => load(app, ref, path, { path: to, replace }, bytes), {
      say: `Saved as ${short(to)}`,
      busy: `Loading ${nameOf(path)}`,
    });
  app.open({
    kind: "ask",
    title: "Save a copy as",
    about: `Of ${path}, on the machine this program runs on.`,
    placeholder: "A path here",
    text: suggested(nameOf(path)),
    enter: "save",
    run: (text) => {
      const given = text.trim().replace(/^~(?=\/|$)/u, NodeOS.homedir());
      if (given === "") return "Say where the copy goes.";
      const to = NodePath.resolve(given);
      if (!NodeFS.existsSync(NodePath.dirname(to)))
        return `${short(NodePath.dirname(to))} is not there.`;
      // A link that leads nowhere has the name too.
      const there = NodeFS.lstatSync(to, { throwIfNoEntry: false });
      if (there && NodeFS.statSync(to, { throwIfNoEntry: false })?.isDirectory())
        return `${short(to)} is a folder.`;
      if (!there) return save(to, false);
      return new Promise((resolve) =>
        app.open({
          kind: "choose",
          closed: () => app.clock.later(0, () => resolve("Another name keeps both.")),
          title: `Replace ${short(to)}?`,
          text: "There is a file with this name. It cannot be brought back.",
          answers: [
            { key: "y", label: "Replace it", run: () => resolve(save(to, true)) },
            { key: "n", label: "Keep it", run: () => {} },
          ],
        }),
      );
    },
  });
}
