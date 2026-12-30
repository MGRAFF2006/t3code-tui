/** Uploads that take time, and pictures that can be drawn. */
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import { encodePng } from "./shrink.ts";
import type { Attachment, Draft } from "../../types.ts";
import type { AttachmentArea, UploadStates } from "./types.ts";

const WIDTH = 160;
const HEIGHT = 100;

/** A valid PNG: a scoreboard's two halves with a bright edge between them. */
export function fakePicture(width = WIDTH, height = HEIGHT): Uint8Array {
  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      pixels.set(
        Math.abs(x - width / 2) < 2
          ? [255, 210, 90]
          : x < width / 2
            ? [230, 232, 236]
            : [30, 80 + Math.round((y / height) * 100), 200],
        (y * width + x) * 3,
      );
  return encodePng(width, height, pixels);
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
