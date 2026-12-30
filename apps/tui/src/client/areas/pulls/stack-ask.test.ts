/** A merge asks for a stack only where there can be one, and never goes on when what it takes along is another. */
import type { PullRequestStack } from "@t3tools/contracts/pullRequest";
import { describe, expect, it } from "vite-plus/test";
import { createStackAsker } from "./stack-ask.ts";

const stackWith = (...numbers: ReadonlyArray<number>) =>
  ({
    id: "s",
    number: 1,
    url: "https://source.test/s",
    base: "main",
    layers: numbers.map((number) => ({
      number,
      headBranch: `b${number}`,
      state: "open",
      headSha: `sha${number}`,
    })),
  }) as PullRequestStack;

describe("a pull request on its own", () => {
  it.each([undefined, {}, { stacks: false }])(
    "is merged without a question where the forge or the server says nothing about stacks: %o",
    async (can) => {
      let asked = 0;
      const stack = createStackAsker({
        number: 4,
        can: () => can,
        read: async () => {
          asked += 1;
          return { ok: false, message: "There is no such thing here." };
        },
        layer: async () => null,
      });
      expect(await stack.now()).toEqual({ ok: true, stack: null, along: [] });
      expect(await stack.other(null)).toBeNull();
      expect(asked).toBe(0);
    },
  );
});

describe("where a plain merge takes along what is below", () => {
  it("goes on with what was seen, and stops when one was put below or nobody answers", async () => {
    let answer: PullRequestStack | null | string = stackWith(3, 4);
    const stack = createStackAsker({
      number: 4,
      can: () => ({ stacks: true, stackActions: false }),
      read: async () =>
        typeof answer === "string" ? { ok: false, message: answer } : { ok: true, value: answer },
      layer: async () => null,
    });
    const seen = await stack.now();
    if (!seen.ok) throw new Error(seen.message);
    expect(seen.stack?.merges).toEqual([3, 4]);
    expect(seen.along).toEqual([{ number: 3, details: null }]);
    expect(await stack.other(seen.stack)).toBeNull();
    // Without having seen it.
    expect(await stack.other(null)).toMatchObject({ ok: false });
    answer = stackWith(2, 3, 4);
    expect(await stack.other(seen.stack)).toMatchObject({ ok: false });
    answer = "The forge is not there.";
    expect(await stack.other(seen.stack)).toEqual({ ok: false, message: answer });
  });
});
