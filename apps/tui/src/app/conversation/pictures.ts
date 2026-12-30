/** Files that hang on messages: shown in place where the terminal can, else in the viewer of this machine. */
// oxlint-disable effecttsgo/node-builtin-import -- files and other programs of this machine
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Failure, ThreadHandle } from "../../client/types.ts";
import { imageCells } from "../../ui/image/images.ts";
import { pngSize } from "../../ui/image/png.ts";
import { saveFile, saveNew } from "../save-file.ts";
import type { App } from "../types.ts";
import { toolOf } from "./arrange.ts";
import { browse, openHere } from "../browse.ts";
import { COMMAND } from "../../name.ts";

type Bytes = { readonly ok: true; readonly bytes: Uint8Array } | Failure;
export type Picture = "loading" | { readonly failed: string } | { readonly png: Uint8Array };

export interface Pictures {
  /** null while it is closed. */
  readonly of: (file: Attachment) => Picture | null;
  /** Shows or hides it here, or opens it elsewhere. */
  readonly enter: (file: Attachment) => void;
  readonly enterWords: (file: Attachment) => string;
  readonly view: (file: Attachment) => void;
  readonly save: (file: Attachment) => void;
  readonly cells: (
    png: Uint8Array,
    most: { readonly width: number; readonly height: number },
  ) => { readonly width: number; readonly height: number } | null;
  readonly version: () => number;
}

/** Only what is looked at. A script or a starter from somebody else must not run because of Enter. */
const LOOKED_AT = /^(?:image\/|video\/|audio\/|application\/pdf$|text\/plain$)/u;
const EXTENSION =
  /\.(?:png|jpe?g|gif|webp|avif|bmp|tiff?|pdf|txt|log|md|csv|mp4|mov|webm|mkv|mp3|wav|ogg|m4a|flac)$/iu;
const canView = (file: Attachment) => LOOKED_AT.test(file.mimeType) && EXTENSION.test(file.name);

const safeName = (name: string) =>
  NodePath.basename(name)
    .replace(/[\0-\x1f\x7f/\\]/gu, "_")
    .replace(/^\.+/u, "") || "file";

/** Copies for the viewer, gone when this program ends. */
let shelf: string | null = null;
async function shelve(file: Attachment, bytes: Uint8Array): Promise<string> {
  if (shelf === null) {
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), `${COMMAND}-view-`));
    shelf = folder;
    process.once("exit", () => NodeFS.rmSync(folder, { recursive: true, force: true }));
  }
  const folder = NodePath.join(shelf, file.id.replace(/[^\w-]/gu, "_"));
  await NodeFSP.mkdir(folder, { recursive: true, mode: 0o700 });
  const path = NodePath.join(folder, safeName(file.name));
  await saveFile(path, bytes, { replace: true });
  return path;
}

const home = (path: string) =>
  NodePath.resolve(path.trim().replace(/^~(?=\/|$)/u, NodeOS.homedir()));

/** Never over a file that is there: `foto.png` becomes `foto (2).png`. */
async function keep(wanted: string, bytes: Uint8Array): Promise<string> {
  await NodeFSP.mkdir(NodePath.dirname(wanted), { recursive: true });
  return saveNew(wanted, bytes);
}

export function createPictures(
  app: App,
  environmentId: EnvironmentId,
  host: {
    readonly changed: () => void;
    readonly webUrl: () => string | null;
    readonly images: ThreadHandle["images"];
  },
): Pictures {
  const open = new Map<string, Picture>();
  let version = 0;
  const set = (file: Attachment, picture: Picture | null) => {
    if (picture === null) open.delete(file.id);
    else open.set(file.id, picture);
    version += 1;
    host.changed();
  };
  const fetchOf = async (file: Attachment): Promise<Bytes> => {
    const call = toolOf(file);
    if (call === null) return app.client.attachmentBytes(environmentId, file);
    const found = await host.images(call);
    if (!found.ok) return found;
    const image = found.images.find(({ name }) => name === file.name) ?? found.images[0];
    return image
      ? { ok: true, bytes: image.bytes }
      : { ok: false, message: "This picture is not kept any more." };
  };
  const showsHere = (file: Attachment) =>
    file.type === "image" && file.mimeType === "image/png" && app.capabilities().images !== null;

  const view = (file: Attachment) => {
    if (!openHere() || !canView(file)) {
      if (openHere()) app.fail(`${file.name} is not a kind of file to look at. Save it with m.`);
      else browse(app, host.webUrl());
      return;
    }
    void app
      .busy(`Fetching ${file.name}`, fetchOf(file))
      .then(async (got) => {
        if (!got.ok) app.fail(got.message);
        else openHere(await shelve(file, got.bytes), app);
      })
      .catch(() => app.fail(`${file.name} could not be written to a folder for the viewer.`));
  };

  return {
    of: (file) => open.get(file.id) ?? null,
    version: () => version,
    cells: (png, most) => imageCells(png, most, app.capabilities().cellPixels),
    enterWords: (file) =>
      open.has(file.id)
        ? "close"
        : showsHere(file)
          ? "show"
          : openHere()
            ? "open"
            : "copy the link",
    enter: (file) => {
      if (open.has(file.id)) set(file, null);
      else if (!showsHere(file)) view(file);
      else {
        set(file, "loading");
        void fetchOf(file).then((got) => {
          if (!open.has(file.id)) return;
          if (!got.ok) set(file, { failed: got.message });
          else if (pngSize(got.bytes) === null)
            set(file, { failed: "This picture is damaged. b opens it." });
          else set(file, { png: got.bytes });
        });
      }
    },
    view,
    save: (file) =>
      app.open({
        kind: "ask",
        title: `Save ${file.name}`,
        placeholder: "Where to",
        text: `~/Downloads/${safeName(file.name)}`,
        enter: "save",
        run: (text) => {
          if (text.trim() === "" || text.trim().endsWith("/")) return "It needs a file name.";
          let kept = "";
          return app
            .enter(
              async () => {
                const got = await fetchOf(file);
                if (!got.ok) return got;
                try {
                  kept = await keep(home(text), got.bytes);
                  return { ok: true };
                } catch {
                  return { ok: false, message: `${text.trim()} could not be written.` };
                }
              },
              { busy: `Fetching ${file.name}` },
            )
            .then((refused) => {
              if (refused === null) app.say(`Saved as ${kept}.`);
              return refused;
            });
        },
      }),
  };
}
