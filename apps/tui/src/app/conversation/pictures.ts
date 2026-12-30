/** Files that hang on messages: shown in place where the terminal can, else in the viewer of this machine. */
// oxlint-disable effecttsgo/node-builtin-import -- files and other programs of this machine
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Failure } from "../../client/types.ts";
import { imageCells } from "../../ui/image/images.ts";
import { pngSize } from "../../ui/image/png.ts";
import type { App } from "../types.ts";
import { browse, openHere } from "../browse.ts";

type Bytes = { readonly ok: true; readonly bytes: Uint8Array } | Failure;
/** The client can fetch what hangs on a message. It does not offer that yet everywhere. */
interface Fetches {
  readonly attachmentBytes?: (environmentId: EnvironmentId, file: Attachment) => Promise<Bytes>;
}

export type Picture = "loading" | { readonly failed: string } | { readonly png: Uint8Array };

export interface Pictures {
  /** null while it is closed. */
  readonly of: (file: Attachment) => Picture | null;
  /** Shows or hides it here, or opens it elsewhere. */
  readonly enter: (file: Attachment) => void;
  readonly enterWords: (file: Attachment) => string;
  readonly view: (file: Attachment) => void;
  /** null while files cannot be fetched. */
  readonly save: ((file: Attachment) => void) | null;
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
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-view-"));
    shelf = folder;
    process.once("exit", () => NodeFS.rmSync(folder, { recursive: true, force: true }));
  }
  const folder = NodePath.join(shelf, file.id.replace(/[^\w-]/gu, "_"));
  await NodeFSP.mkdir(folder, { recursive: true, mode: 0o700 });
  const path = NodePath.join(folder, safeName(file.name));
  await NodeFSP.writeFile(path, bytes, { mode: 0o600 });
  return path;
}

const home = (path: string) =>
  NodePath.resolve(path.trim().replace(/^~(?=\/|$)/u, NodeOS.homedir()));

/** Never over a file that is there: `foto.png` becomes `foto (2).png`. */
async function writeNew(wanted: string, bytes: Uint8Array): Promise<string> {
  const { dir, name, ext } = NodePath.parse(wanted);
  await NodeFSP.mkdir(dir, { recursive: true });
  for (let number = 1; ; number += 1) {
    const path = number === 1 ? wanted : NodePath.join(dir, `${name} (${number})${ext}`);
    try {
      await NodeFSP.writeFile(path, bytes, { flag: "wx" });
      return path;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
  }
}

export function createPictures(
  app: App,
  environmentId: EnvironmentId,
  host: { readonly changed: () => void; readonly webUrl: () => string | null },
): Pictures {
  const open = new Map<string, Picture>();
  let version = 0;
  const { attachmentBytes } = app.client as Fetches;
  const set = (file: Attachment, picture: Picture | null) => {
    if (picture === null) open.delete(file.id);
    else open.set(file.id, picture);
    version += 1;
    host.changed();
  };
  const fetchOf = (file: Attachment): Promise<Bytes> =>
    attachmentBytes?.(environmentId, file) ??
    Promise.resolve({ ok: false, message: "Files cannot be fetched here yet." });
  const showsHere = (file: Attachment) =>
    attachmentBytes !== undefined &&
    file.type === "image" &&
    file.mimeType === "image/png" &&
    app.capabilities().images !== null;

  const view = (file: Attachment) => {
    if (attachmentBytes === undefined || !openHere() || !canView(file)) {
      if (attachmentBytes !== undefined && openHere())
        app.fail(`${file.name} is not a kind of file to look at. Save it with m.`);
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
    save:
      attachmentBytes === undefined
        ? null
        : (file) =>
            app.open({
              kind: "ask",
              title: `Save ${file.name}`,
              placeholder: "Where to",
              text: `~/Downloads/${safeName(file.name)}`,
              enter: "save",
              run: (text) => {
                if (text.trim() === "" || text.trim().endsWith("/")) return "It needs a file name.";
                void app
                  .busy(`Fetching ${file.name}`, fetchOf(file))
                  .then(async (got) => {
                    if (!got.ok) app.fail(got.message);
                    else app.say(`Saved as ${await writeNew(home(text), got.bytes)}.`);
                  })
                  .catch(() => app.fail(`${text.trim()} could not be written.`));
                return null;
              },
            }),
  };
}
