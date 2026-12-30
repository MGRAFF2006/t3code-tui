/** Keeps a copy of a file on the machine this program runs on. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- plain files, outside of any Effect runtime
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import type * as NodeStreamWeb from "node:stream/web";
import type { Result, ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const short = (path: string) => path.replace(`${NodeOS.homedir()}/`, "~/");

/** The person's folder for such things, if there is one. */
function suggested(name: string): string {
  const downloads = NodePath.join(NodeOS.homedir(), "Downloads");
  return short(NodePath.join(NodeFS.existsSync(downloads) ? downloads : NodeOS.homedir(), name));
}

async function load(
  app: App,
  ref: ThreadRef,
  path: string,
  to: string,
  bytes: Uint8Array | null,
): Promise<Result> {
  if (bytes !== null)
    try {
      NodeFS.writeFileSync(to, bytes);
      return { ok: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      return { ok: false, message: `The copy could not be saved. ${reason}`.trim() };
    }
  const address = await app.client.fileAddress(ref, path, "keep");
  if (!address.ok) return address;
  const part = `${to}.part`;
  try {
    const response = await fetch(address.url, { redirect: "error" });
    if (!response.ok || response.body === null)
      return { ok: false, message: `${nameOf(path)} could not be loaded.` };
    await NodeStream.promises.pipeline(
      NodeStream.Readable.fromWeb(response.body as NodeStreamWeb.ReadableStream<Uint8Array>),
      NodeFS.createWriteStream(part, { flags: "w" }),
    );
    NodeFS.renameSync(part, to);
    return { ok: true };
  } catch (error) {
    NodeFS.rmSync(part, { force: true });
    const reason = error instanceof Error ? error.message : "";
    return { ok: false, message: `The copy could not be saved. ${reason}`.trim() };
  }
}

export function saveCopy(app: App, ref: ThreadRef, path: string, bytes: Uint8Array | null): void {
  const save = (to: string) =>
    void app.act(() => load(app, ref, path, to, bytes), {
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
      if (NodeFS.existsSync(to) && NodeFS.statSync(to).isDirectory())
        return `${short(to)} is a folder.`;
      if (!NodeFS.existsSync(to)) save(to);
      else
        app.open({
          kind: "choose",
          title: `Replace ${short(to)}?`,
          text: "There is a file with this name. It cannot be brought back.",
          answers: [
            { key: "y", label: "Replace it", run: () => save(to) },
            { key: "n", label: "Keep it", run: () => {} },
          ],
        });
      return null;
    },
  });
}
