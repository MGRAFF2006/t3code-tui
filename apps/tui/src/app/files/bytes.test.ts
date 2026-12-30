import { expect, it } from "vite-plus/test";
import { atMost } from "./bytes.ts";

it("stops at the limit, whatever was said about the size before", async () => {
  let sent = 0;
  let ended = false;
  async function* endless() {
    try {
      for (;;) {
        sent += 1;
        yield new Uint8Array(1_000);
      }
    } finally {
      ended = true;
    }
  }
  expect(await atMost(endless(), 5_000)).toBeNull();
  expect([sent, ended]).toEqual([6, true]);
  async function* two() {
    yield new Uint8Array([1, 2]);
    yield new Uint8Array([3]);
  }
  expect(await atMost(two(), 3)).toEqual(new Uint8Array([1, 2, 3]));
});
