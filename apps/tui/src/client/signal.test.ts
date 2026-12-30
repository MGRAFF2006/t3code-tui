import { expect, it } from "@effect/vitest";
import { createSignal } from "./signal.ts";

it("tells a listener once, also one that leaves and joins again while it is told", () => {
  const signal = createSignal(0);
  let told = 0;
  let leave = () => {};
  const listen = () => {
    told += 1;
    if (told > 5) throw new Error("It goes round without end.");
    leave();
    leave = signal.subscribe(listen);
  };
  leave = signal.subscribe(listen);
  signal.set(1);
  expect(told).toBe(1);
  signal.set(2);
  expect(told).toBe(2);
});
