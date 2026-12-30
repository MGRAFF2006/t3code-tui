import { expect, it } from "@effect/vitest";
import { boundedBytes } from "./download.ts";

it("stops reading at the limit, whatever the server said about the length", async () => {
  let sent = 0;
  const endless = () =>
    new ReadableStream<Uint8Array>({
      pull: (stream) => {
        sent += 1;
        stream.enqueue(new Uint8Array(10));
      },
    });
  expect(
    await boundedBytes(new Response(endless(), { headers: { "content-length": "5" } }), 100),
  ).toBe(null);
  expect(sent).toBeLessThan(15);
  sent = 0;
  expect(
    await boundedBytes(new Response(endless(), { headers: { "content-length": "101" } }), 100),
  ).toBe(null);
  expect(sent).toBeLessThan(3);
  expect(await boundedBytes(new Response(new Uint8Array(100).fill(7)), 100)).toEqual(
    new Uint8Array(100).fill(7),
  );
});
