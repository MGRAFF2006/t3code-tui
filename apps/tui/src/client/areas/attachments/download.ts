/** Reads an answer up to T3's own limit for a file, whatever the server says or sends. */
import { PROVIDER_SEND_TURN_MAX_FILE_BYTES } from "@t3tools/contracts/chatAttachment";

export const MOST_BYTES = PROVIDER_SEND_TURN_MAX_FILE_BYTES;

/** null when there is more. The rest is not read then. */
export async function boundedBytes(
  response: Pick<Response, "body" | "headers">,
  most: number = MOST_BYTES,
): Promise<Uint8Array | null> {
  const { body } = response;
  if (body === null) return new Uint8Array();
  const reader = (body as ReadableStream<Uint8Array>).getReader();
  const pieces: Array<Uint8Array> = [];
  let length = 0;
  const said = Number(response.headers.get("content-length") ?? 0);
  for (let more = !(said > most); more;) {
    const { done, value } = await reader.read();
    if (done) {
      const all = new Uint8Array(length);
      let at = 0;
      for (const piece of pieces) {
        all.set(piece, at);
        at += piece.length;
      }
      return all;
    }
    length += value.length;
    more = length <= most;
    pieces.push(value);
  }
  await reader.cancel().catch(() => {});
  return null;
}
