/** The bytes of a file, in one piece. What is larger than allowed is not loaded. */
import type { Failure, ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { sizeOf } from "./kinds.ts";

type Bytes = { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> } | Failure;

export async function loadBytes(
  app: App,
  ref: ThreadRef,
  path: string,
  most: number,
): Promise<Bytes> {
  const small = await app.client.readFileBytes(ref, path);
  if (small.ok) return { ok: true, bytes: new Uint8Array(small.bytes) };
  const address = await app.client.fileAddress(ref, path, "keep");
  if (!address.ok) return address;
  const no: Failure = { ok: false, message: "This file could not be loaded." };
  try {
    // oxlint-disable-next-line effecttsgo/global-fetch -- a signed address, outside of any Effect runtime
    const response = await fetch(address.url, { redirect: "error" });
    if (!response.ok) return no;
    if (Number(response.headers.get("content-length")) > most) {
      await response.body?.cancel();
      return { ok: false, message: `It is larger than ${sizeOf(most)}, too much to open here.` };
    }
    return { ok: true, bytes: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return no;
  }
}
