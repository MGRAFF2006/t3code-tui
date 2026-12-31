/** Images and files for a message, copied into this client's folder so a draft survives changes of the original. */
// oxlint-disable effecttsgo/node-builtin-import -- plain file access before the Effect runtime exists
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { shrinkPng } from "./areas/attachments/shrink.ts";
import { copyFiles, dropFiles, privateFolder, removeFile } from "./files.ts";
import type { Attachment, AttachmentSource, Failure } from "./types.ts";

export interface AttachmentFiles {
  readonly add: (source: AttachmentSource) => Promise<Attachment | Failure>;
  readonly read: (attachment: Pick<Attachment, "id">) => Promise<Uint8Array>;
  readonly drop: (attachments: ReadonlyArray<Pick<Attachment, "id">>) => void;
  readonly copy: (attachments: ReadonlyArray<Attachment>) => ReadonlyArray<Attachment>;
}

const failure = (message: string): Failure => ({ ok: false, message });
const MIB = 1024 * 1024;

/** Reads the kind from the bytes: a screenshot from the clipboard has no name to go by. */
function imageType(bytes: Uint8Array): string | null {
  const text = (start: number, length: number) =>
    String.fromCharCode(...bytes.subarray(start, start + length));
  if (text(1, 3) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (text(0, 4) === "GIF8") return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") return "image/webp";
  return null;
}

const localPath = (input: string) => {
  const path = input.trim().replace(/^file:\/\//u, "");
  return NodePath.resolve(path.replace(/^~(?=\/|$)/u, NodeOS.homedir()));
};

export function createAttachmentFiles(stateFolder: string): AttachmentFiles {
  const folder = NodePath.join(stateFolder, "attachments");
  const at = (id: string) => NodePath.join(folder, id);
  return {
    add: async (source) => {
      const [{ mediaMimeTypeFromExtension }, { readImageDimensions }, limits] = await Promise.all([
        import("@t3tools/shared/mediaPreview"),
        import("@t3tools/shared/imageDimensions"),
        import("@t3tools/contracts/chatAttachment"),
      ]);
      let bytes: Uint8Array;
      let name: string;
      if ("path" in source) {
        const path = localPath(source.path);
        name = NodePath.basename(path);
        const stat = await NodeFSP.stat(path).catch(() => null);
        if (stat === null) return failure(`${name} was not found.`);
        if (!stat.isFile()) return failure(`${name} is not a file.`);
        if (stat.size > limits.PROVIDER_SEND_TURN_MAX_FILE_BYTES)
          return failure(
            `${name} is larger than ${limits.PROVIDER_SEND_TURN_MAX_FILE_BYTES / MIB} MB.`,
          );
        try {
          bytes = await NodeFSP.readFile(path);
        } catch {
          return failure(`${name} cannot be read. Check its permissions.`);
        }
      } else ({ bytes, name } = source);
      if (bytes.length === 0) return failure(`${name} is empty.`);
      const image = imageType(bytes);
      let pixels = image ? readImageDimensions(bytes) : null;
      if (pixels && image === "image/png" && source.largest !== undefined) {
        const smaller = shrinkPng(bytes, pixels, source.largest);
        if (smaller) {
          bytes = smaller;
          pixels = readImageDimensions(bytes);
        }
      }
      const limit = image
        ? limits.PROVIDER_SEND_TURN_MAX_IMAGE_BYTES
        : limits.PROVIDER_SEND_TURN_MAX_FILE_BYTES;
      if (bytes.length > limit) return failure(`${name} is larger than ${limit / MIB} MB.`);
      const id = NodeCrypto.randomUUID();
      privateFolder(folder);
      await NodeFSP.writeFile(at(id), bytes, { mode: 0o600, flag: "wx" });
      return {
        id,
        type: image ? "image" : "file",
        name: name.slice(-255),
        mimeType:
          image ?? mediaMimeTypeFromExtension(NodePath.extname(name)) ?? "application/octet-stream",
        sizeBytes: bytes.length,
        pixels: pixels && { width: pixels.width, height: pixels.height },
      };
    },
    read: async ({ id }) => {
      // Ids of sent files come from a server and must not lead out of the folder.
      if (!/^[\w-]+$/u.test(id)) throw new Error("not a file of this client");
      return NodeFSP.readFile(at(id));
    },
    drop: dropFiles(stateFolder),
    copy: copyFiles(stateFolder),
  };
}

/** Removes copies no draft and no unsent message mentions, left by a crash. Young ones may just be on their way in. */
export function dropStrayFiles(stateFolder: string, used: ReadonlySet<string>, now: number): void {
  const folder = NodePath.join(stateFolder, "attachments");
  if (!NodeFS.existsSync(folder)) return;
  for (const id of NodeFS.readdirSync(folder)) {
    const path = NodePath.join(folder, id);
    const age = now - (NodeFS.statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? now);
    if (!used.has(id) && age > 24 * 60 * 60_000) removeFile(path);
  }
}
