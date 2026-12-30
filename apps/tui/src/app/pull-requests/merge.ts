/** What changes the state of a pull request. A merge names its method and its target and is confirmed. */
import type { PullRequestAction, PullRequestMergeMethod } from "@t3tools/contracts/pullRequest";
import type { PullRequest, PullRequestDetails, Stack } from "../../client/areas/pulls/types.ts";
import { confirmed } from "../confirm.ts";
import { count } from "../format.ts";
import type { App, Possible } from "../types.ts";
import { asWhom } from "./as-whom.ts";
import { sortChecks } from "./checks.ts";

const METHODS: Readonly<Record<PullRequestMergeMethod, string>> = {
  merge: "With a merge commit",
  squash: "Squashed into one commit",
  rebase: "Rebased, every commit by itself",
  "fast-forward": "Fast-forward, every commit as it is",
};

/** Why it cannot be merged now. */
export function mergeable(details: PullRequestDetails): Possible {
  if (details.can.actions.includes("merge")) return true;
  if (details.state !== "open") return false;
  if (details.draft) return "It is a draft. “Mark ready for review” comes first.";
  if (details.mergeable === "conflicting") return `It conflicts with ${details.base}.`;
  const { loud } = sortChecks(details.checks.filter(({ required }) => required));
  if (loud.length > 0) return "Required checks have not passed.";
  if (details.review === "review-required") return "It needs a review first.";
  if (details.review === "changes-requested") return "Changes were requested.";
  return "The forge does not allow a merge now.";
}

/** What speaks against a merge, although the forge may allow it. */
function against(details: PullRequestDetails): ReadonlyArray<string> {
  const { checks, behind, base, review, mergeable } = details;
  const { loud } = sortChecks(checks);
  const failed = loud.filter(({ status }) => status === "failure").length;
  const running = loud.filter(({ status }) => status === "pending").length;
  return [
    failed > 0 ? `${count(failed, "check")} failed` : "",
    running > 0 ? `${count(running, "check")} ${running === 1 ? "is" : "are"} still running` : "",
    review === "changes-requested" ? "changes were requested" : "",
    mergeable === "conflicting" ? `it conflicts with ${base}` : "",
    behind !== null && behind > 0 ? `it is ${count(behind, "commit")} behind ${base}` : "",
  ].filter(Boolean);
}
const warnings = (details: PullRequestDetails): string =>
  against(details)
    .map((words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`)
    .join(" ");

export async function openMerge(
  app: App,
  pull: PullRequest,
  action: "merge" | "enable-auto-merge" = "merge",
): Promise<void> {
  const { details, ref } = pull.get();
  if (!details) return;
  const { branch, commits, can } = details;
  const as = asWhom(app, ref);
  let stack: Stack | null = null;
  /** What a merge takes along, with what is known of it. */
  const layers = new Map<number, PullRequestDetails | null>([[ref.number, details]]);
  if (can.stacks) {
    const isHere = app.here();
    const found = await app.busy("Looking what goes with it", pull.stack());
    if (!found.ok) {
      app.fail(found.message, () => void openMerge(app, pull, action));
      return;
    }
    if (!isHere(`You went on, so #${ref.number} is not merged.`)) return;
    stack = found.stack;
    for (const layer of found.along) layers.set(layer.number, layer.details);
  }
  if (stack?.blocked != null) {
    app.fail(stack.blocked);
    return;
  }
  const base = stack?.base ?? details.base;
  const run = (mergeMethod: PullRequestMergeMethod) =>
    void app.act(() => pull.act(action, { mergeMethod, headSha: details.headSha, stack }), {
      busy: action === "merge" ? `Merging into ${base}` : "Switching it on",
      say:
        action === "merge"
          ? `Merged into ${base}.`
          : `It merges into ${base} by itself once everything passed.`,
    });
  const [only, ...others] = can.mergeMethods;
  if (only === undefined) {
    app.fail("The forge does not say how this can be merged. b opens it in the browser.");
    return;
  }
  // They may still be on their way.
  const own = `${commits.length > 0 ? `${count(commits.length, "commit")} of ` : ""}${branch}.`;
  // The forge does not merge a layer without those below it.
  const what =
    stack !== null && stack.merges.length > 1
      ? `It stands on others, so these are merged together: ${stack.merges.map((number) => `#${number}`).join(", ")}.`
      : own;
  const layerLine = (number: number): ReadonlyArray<string> => {
    const known = layers.get(number);
    if (!known) return [`#${number}  its state is not known here`];
    const words = against(known);
    return words.length === 0 ? [] : [`#${number}  ${words.join(", ")}`];
  };
  app.open({
    kind: "choose",
    title:
      action === "merge"
        ? `Merge #${ref.number} into ${base}?`
        : `Merge #${ref.number} into ${base} once everything passed?`,
    // The account can come in while the question is open.
    text: () =>
      stack !== null && stack.merges.length > 1
        ? [what, ...stack.merges.flatMap(layerLine), as.sentence()].filter(Boolean).join("\n")
        : [what, warnings(details), as.sentence()].filter(Boolean).join(" "),
    answers: [
      ...(others.length === 0
        ? [{ key: "y", label: METHODS[only], run: () => run(only) }]
        : can.mergeMethods.map((method, index) => ({
            key: String(index + 1),
            label: METHODS[method],
            run: () => run(method),
          }))),
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}

interface Step {
  readonly action: PullRequestAction;
  readonly name: string;
  readonly terms: ReadonlyArray<string>;
  readonly say: string;
  readonly back?: PullRequestAction;
  /** What is lost. Without it nothing is asked. */
  readonly lost?: (details: PullRequestDetails) => string;
}

export const STEPS: ReadonlyArray<Step> = [
  {
    action: "ready",
    name: "Mark ready for review",
    terms: ["draft", "undraft"],
    say: "Ready for review. ^Z undoes",
    back: "draft",
  },
  {
    action: "draft",
    name: "Make it a draft again",
    terms: ["convert"],
    say: "It is a draft. ^Z undoes",
    back: "ready",
  },
  {
    action: "disable-auto-merge",
    name: "Do not merge by itself",
    terms: ["auto-merge", "cancel"],
    say: "It waits for somebody to merge it.",
  },
  {
    action: "approve-workflows",
    name: "Let the checks run",
    terms: ["approve", "workflows"],
    say: "The checks may run.",
  },
  {
    action: "close",
    name: "Close without merging",
    terms: [],
    say: "Closed. ^Z undoes",
    back: "reopen",
  },
  {
    action: "reopen",
    name: "Open it again",
    terms: ["reopen"],
    say: "Open again. ^Z undoes",
    back: "close",
  },
  {
    action: "delete-branch",
    name: "Delete the branch",
    terms: ["clean up"],
    say: "The branch is gone.",
    lost: ({ branch }) => `${branch} goes away on the forge. Copies on your machines stay.`,
  },
  {
    action: "revert",
    name: "Revert it in a new pull request",
    terms: ["undo"],
    say: "A pull request that takes it back is there.",
    lost: ({ base }) => `It opens a pull request into ${base}. Nothing is merged yet.`,
  },
];

export function takeStep(app: App, pull: PullRequest, step: Step): void {
  const { details, ref } = pull.get();
  if (!details) return;
  const { action, back, say, name, lost } = step;
  const run = () =>
    void app.act(() => pull.act(action), {
      say,
      busy: "One moment",
      ...(back !== undefined && { undo: () => pull.act(back) }),
    });
  if (!lost) {
    run();
    return;
  }
  confirmed(app, `${name}?`, lost(details), `${name} (#${ref.number})`, run);
}

export function updateBranch(app: App, pull: PullRequest): void {
  const { details } = pull.get();
  if (!details) return;
  const { base, branch, can } = details;
  const run = (updateMethod: "merge" | "rebase") =>
    void app.act(() => pull.act("update-branch", { updateMethod }), {
      busy: `Updating ${branch}`,
      say: `${branch} has what is new in ${base}.`,
    });
  const [only, ...others] = can.updateMethods;
  if (only !== undefined && others.length === 0) {
    run(only);
    return;
  }
  app.open({
    kind: "choose",
    title: `Bring ${branch} up to date with ${base}`,
    answers: can.updateMethods.map((method, index) => ({
      key: String(index + 1),
      label: method === "merge" ? `Merge ${base} into it` : `Rebase it on ${base}`,
      ...(method === "rebase" && { note: "rewrites its commits" }),
      run: () => run(method),
    })),
  });
}
