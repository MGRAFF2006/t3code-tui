/** What a merge takes along, asked right before it. A forge that knows no stacks is never asked. */
import type { PullRequestStack } from "@t3tools/contracts/pullRequest";
import type { Answer } from "../../ask.ts";
import { failure } from "../../errors.ts";
import type { Failure } from "../../types.ts";
import { isSameMerge, stackOf } from "./stack.ts";
import type { PullRequest, PullRequestDetails, Stack } from "./types.ts";

export function createStackAsker(options: {
  readonly number: number;
  /** Of the forge. A server from before stacks says nothing about them. */
  readonly can: () =>
    | { readonly stacks?: boolean | undefined; readonly stackActions?: boolean | undefined }
    | undefined;
  /** Asks the forge, past everything that is remembered. */
  readonly read: () => Promise<Answer<PullRequestStack | null>>;
  /** Another one of the stack, or null when it cannot be read. */
  readonly layer: (number: number) => Promise<PullRequestDetails | null>;
}): {
  readonly now: PullRequest["stack"];
  /** Why a merge has to be asked again. null: it takes along what the person saw. */
  readonly other: (seen: Stack | null | undefined) => Promise<Failure | null>;
} {
  const { number, can, read, layer } = options;
  const ask = async (): Promise<{ readonly ok: true; readonly stack: Stack | null } | Failure> => {
    const forge = can();
    if (forge?.stacks !== true) return { ok: true, stack: null };
    const found = await read();
    if (!found.ok) return found;
    const { value } = found;
    return { ok: true, stack: value && stackOf(value, number, forge.stackActions === true) };
  };
  return {
    now: async () => {
      const found = await ask();
      if (!found.ok) return found;
      const others = found.stack?.merges.filter((each) => each !== number) ?? [];
      const along = await Promise.all(
        others.map(async (each) => ({ number: each, details: await layer(each) })),
      );
      return { ...found, along };
    },
    // Some forges merge what is below a layer along with it, so nobody does that without having seen it.
    other: async (seen) => {
      // GitHub compares every commit itself.
      if (seen?.asOne) return null;
      const fresh = await ask();
      if (!fresh.ok) return fresh;
      const isSeen = seen && fresh.stack ? isSameMerge(seen, fresh.stack) : !seen && !fresh.stack;
      return isSeen
        ? null
        : failure(
            "What would be merged with it changed, so nothing was merged. Ask again to see it.",
          );
    },
  };
}
