/** Pull requests that build on each other, in the words of this client. Pure. */
import {
  pullRequestStackMergeScope,
  type PullRequestStackMergeBlocker,
} from "@t3tools/client-runtime/pull-request-stack";
import type { PullRequestStack } from "@t3tools/contracts/pullRequest";
import type { Stack } from "./types.ts";

const BLOCKED: Readonly<Record<PullRequestStackMergeBlocker, string>> = {
  "not-in-stack": "It is not in this stack any more. ^R reads it again.",
  "no-open-layers": "It is not open.",
  "closed-layers": "One below it in the stack was closed without merging.",
  "draft-layers": "One below it in the stack, or itself, is a draft.",
  "missing-revisions": "The forge did not say what is newest in the stack. ^R reads it again.",
};

export function stackOf(stack: PullRequestStack, number: number, asOne: boolean): Stack {
  const { layers, blocker } = pullRequestStackMergeScope(stack, number);
  return {
    number: stack.number,
    base: stack.base,
    layers: stack.layers.map(({ number: at, title, state, isDraft, headSha }) => ({
      number: at,
      title: title ?? null,
      state,
      draft: isDraft === true,
      headSha: headSha ?? null,
    })),
    merges: layers.map((layer) => layer.number),
    asOne,
    // Only a merge as one names the commits of every layer.
    blocked:
      blocker === null || (blocker === "missing-revisions" && !asOne) ? null : BLOCKED[blocker],
  };
}

/** What a merge names, so that the forge refuses when somebody pushed to one of the layers. */
export const headsOf = ({ layers, merges }: Stack) =>
  layers.flatMap(({ number, headSha }) =>
    headSha !== null && merges.includes(number) ? [{ number, headSha }] : [],
  );

/** Whether a merge would still take along what the person was shown. */
export const isSameMerge = (seen: Stack, now: Stack): boolean =>
  seen.merges.join() === now.merges.join() &&
  JSON.stringify(headsOf(seen)) === JSON.stringify(headsOf(now));
