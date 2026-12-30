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

export function stackOf(stack: PullRequestStack, number: number, canMerge: boolean): Stack {
  const scope = pullRequestStackMergeScope(stack, number);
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
    merges: canMerge ? scope.layers.map((layer) => layer.number) : null,
    blocked: scope.blocker === null ? null : BLOCKED[scope.blocker],
  };
}

/** What a merge names, so that the forge refuses when somebody pushed to one of the layers. */
export const headsOf = ({ layers, merges }: Stack) =>
  layers.flatMap(({ number, headSha }) =>
    headSha !== null && merges?.includes(number) ? [{ number, headSha }] : [],
  );
