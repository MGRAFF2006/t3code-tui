/** Uploads that take time, and pictures that can be drawn. */
import * as NodeZlib from "node:zlib";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { Attachment, Draft } from "../../types.ts";
import type { AttachmentArea, UploadStates } from "./types.ts";

const WIDTH = 160;
const HEIGHT = 100;

/** A valid PNG: a scoreboard's two halves with a bright edge between them. */
export function fakePicture(): Uint8Array {
  const rows = Buffer.alloc(HEIGHT * (1 + WIDTH * 3));
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const color =
        Math.abs(x - WIDTH / 2) < 2
          ? [255, 210, 90]
          : x < WIDTH / 2
            ? [230, 232, 236]
            : [30, 80 + y, 200];
      rows.set(color, y * (1 + WIDTH * 3) + 1 + x * 3);
    }
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const frame = Buffer.alloc(body.length + 8);
    frame.writeUInt32BE(data.length, 0);
    frame.set(body, 4);
    frame.writeUInt32BE(NodeZlib.crc32(body), body.length + 4);
    return frame;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 2], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", NodeZlib.deflateSync(rows)),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

/** What was attached with its bytes, by attachment id. */
const given = new Map<string, Uint8Array>();
export const keepFakeBytes = (id: string, bytes: Uint8Array) => void given.set(id, bytes);

export const fakeAttachments = (simulation: Simulation): AttachmentArea => ({
  attachmentBytes: (environmentId, { id, type, name }: Attachment) =>
    simulation.act("attachmentBytes", environmentId, () => ({
      ok: true as const,
      bytes:
        given.get(id) ??
        (type === "image" ? fakePicture() : new TextEncoder().encode(`Inhalt von ${name}\n`)),
    })),
});

/** `failNext("upload", …)` lets one fail. With a latency it stops at 43 % on the way. */
export function fakeUploads(
  simulation: Simulation,
): Pick<Draft, "uploads" | "retryUpload"> & { readonly start: (id: string) => void } {
  const uploads = createSignal<UploadStates>({});
  const show = (id: string, state: UploadStates[string]) =>
    uploads.set({ ...uploads.get(), [id]: state });
  const start = (id: string) => {
    show(id, { state: "uploading", percent: 0 });
    void (async () => {
      await simulation.act("uploading", null, () => null);
      show(id, { state: "uploading", percent: 43 });
      const failed = await simulation.act("upload", null, () => null);
      show(id, failed ? { state: "failed", message: failed.message } : { state: "uploaded" });
    })();
  };
  return { uploads, start, retryUpload: start };
}
