/** The bytes of a file, in one piece. What is larger than allowed is not loaded. */
import type { Failure, ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { sizeOf } from "./kinds.ts";

type Bytes = { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> } | Failure;

const PATIENCE_MS = 60_000;

/** What the machine says about the size is only a hint. Counted is what arrives, and it stops at the limit. */
export async function atMost(
  body: AsyncIterable<Uint8Array>,
  most: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const parts: Array<Uint8Array> = [];
  let size = 0;
  for await (const part of body) {
    size += part.byteLength;
    // Leaving the loop also ends the transfer.
    if (size > most) return null;
    parts.push(part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all;
}

export async function loadBytes(
  app: App,
  ref: ThreadRef,
  path: string,
  most: number,
): Promise<Bytes> {
  const large: Failure = {
    ok: false,
    message: `It is larger than ${sizeOf(most)}, too much to open here.`,
  };
  const small = await app.client.readFileBytes(ref, path);
  if (small.ok)
    return small.bytes.byteLength > most ? large : { ok: true, bytes: new Uint8Array(small.bytes) };
  const address = await app.client.fileAddress(ref, path, "keep");
  if (!address.ok) return address;
  const no: Failure = { ok: false, message: "This file could not be loaded." };
  try {
    // oxlint-disable-next-line effecttsgo/global-fetch -- a signed address, outside of any Effect runtime
    const response = await fetch(address.url, {
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (!response.ok || response.body === null) return no;
    if (Number(response.headers.get("content-length")) > most) {
      await response.body.cancel();
      return large;
    }
    const bytes = await atMost(response.body, most);
    return bytes === null ? large : { ok: true, bytes };
  } catch {
    return no;
  }
}
