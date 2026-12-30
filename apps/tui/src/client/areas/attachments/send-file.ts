/** Posts a file and tells how far it is. `fetch` does not say. */
// oxlint-disable effecttsgo/node-builtin-import -- a plain request with progress; the address is signed
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";

const PIECE = 64 * 1024;

/** Resolves with the status of the answer. Rejects when the connection breaks or `signal` ends it. */
export function sendFile(
  url: string,
  file: { readonly bytes: Uint8Array; readonly mimeType: string },
  signal: AbortSignal,
  /** 0 to 99; the rest is the answer. */
  onProgress: (percent: number) => void,
): Promise<number> {
  const { bytes, mimeType } = file;
  return new Promise((resolve, reject) => {
    const { request: open } = new URL(url).protocol === "https:" ? NodeHttps : NodeHttp;
    const request = open(
      url,
      {
        method: "POST",
        signal,
        headers: { "content-type": mimeType, "content-length": bytes.length },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    request.on("error", reject);
    const write = (from: number) => {
      if (from >= bytes.length) return void request.end();
      const to = Math.min(bytes.length, from + PIECE);
      request.write(bytes.subarray(from, to), (error) => {
        if (error) return;
        onProgress(Math.min(99, Math.floor((to / bytes.length) * 100)));
        write(to);
      });
    };
    write(0);
  });
}
