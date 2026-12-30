import { expect, it } from "vite-plus/test";
import { offerFor } from "./remote.ts";

it("never offers a T3 Code that is older than the one that ran on the data", () => {
  const offer = (idleVersion: string | null, wrote: string | null) => {
    const { version, installs } = offerFor({ idleVersion, wrote }, "0.1.18");
    return [version, installs];
  };
  expect(offer(null, null)).toEqual(["0.1.18", true]);
  expect(offer(null, "0.1.17")).toEqual(["0.1.18", true]);
  expect(offer("0.1.17", "0.1.17")).toEqual(["0.1.17", false]);
  expect(offer(null, "0.1.19-nightly.20261230.1")).toEqual(["0.1.19-nightly.20261230.1", true]);
  expect(offer("0.1.18", "0.1.19")).toEqual(["0.1.19", true]);
  expect(offer("0.1.20", "0.1.19")).toEqual(["0.1.20", false]);
});
