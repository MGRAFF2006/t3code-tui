/** "Submit review": a verdict, with the comments that wait and a summary. */
import type { PullRequestReviewVerdict } from "@t3tools/contracts/pullRequest";
import type { PullRequest } from "../../client/areas/pulls/types.ts";
import { count } from "../format.ts";
import { onceFree } from "../once-free.ts";
import type { App } from "../types.ts";
import { asWhom } from "./as-whom.ts";
import type { ReviewDrafts } from "./review-drafts.ts";

const NAMES: Readonly<Record<PullRequestReviewVerdict, readonly [label: string, said: string]>> = {
  comment: ["Comment", "Review submitted."],
  approve: ["Approve", "Approved."],
  "request-changes": ["Request changes", "Changes requested."],
};
const ORDER: ReadonlyArray<PullRequestReviewVerdict> = ["comment", "approve", "request-changes"];

export const BEHIND =
  "New commits came in since you wrote your comments. Look at the changes again before you submit.";
/** New commits came in since the comments were written. */
export const isBehind = (pull: PullRequest, drafts: ReviewDrafts): boolean => {
  const { comments, head } = drafts.get();
  const now = pull.get().details?.headSha ?? null;
  return comments.length > 0 && head !== null && now !== null && head !== now;
};

export function openSubmit(app: App, pull: PullRequest, drafts: ReviewDrafts): void {
  const { details } = pull.get();
  if (!details) return;
  const { comments, summary } = drafts.get();
  const whom = asWhom(app, pull.get().ref);
  const again = () => openSubmit(app, pull, drafts);

  const send = async (verdict: PullRequestReviewVerdict) => {
    if (verdict !== "approve" && comments.length === 0 && summary === "") {
      app.fail(
        "There is nothing to say yet. Comment on a line with i, or write a summary with Tab.",
      );
      return;
    }
    const sent = await app.act(() => pull.review({ verdict, text: summary, comments }), {
      say: NAMES[verdict][1],
      busy: "Submitting",
    });
    if (!sent) return;
    // More may have been written meanwhile.
    const left = drafts.get();
    drafts.set({
      comments: left.comments.filter((comment) => !comments.includes(comment)),
      summary: left.summary === summary ? "" : left.summary,
    });
  };
  const writeSummary = () => {
    app.closeSheets();
    app.open({
      kind: "ask",
      title: "Summary of the review",
      placeholder: "What it comes down to",
      text: summary,
      multiline: true,
      enter: "keep",
      draft: {
        get: () => drafts.get().summary,
        set: (text) => drafts.set({ summary: text.trim() }),
      },
      run: () => {
        // The sheet closes first.
        onceFree(app, again);
        return null;
      },
    });
  };

  const verdicts = ORDER.filter((verdict) => details.can.verdicts.includes(verdict));
  const said = [
    isBehind(pull, drafts) ? BEHIND : "",
    comments.length > 0
      ? `${count(comments.length, "comment")} ${comments.length === 1 ? "goes" : "go"} with it.`
      : "",
    summary === "" ? "" : `Summary: ${summary.replace(/\s+/gu, " ")}`,
    // Without this it looks as if something were missing.
    details.state === "open" && !verdicts.includes("approve")
      ? "The forge only takes a comment from you here, as on every pull request of your own."
      : "",
  ].filter(Boolean);
  app.open({
    kind: "choose",
    title: "Submit review",
    verb: "submit as",
    text: () => {
      const as = whom.short();
      return [...said, ...(as === "" ? [] : [`It goes out ${as}.`])].join(" ");
    },
    answers: verdicts.map((verdict, index) => ({
      key: String(index + 1),
      label: NAMES[verdict][0],
      run: () => void send(verdict),
    })),
    hints: [
      {
        keys: "Tab",
        label: summary === "" ? "write a summary" : "change the summary",
        run: writeSummary,
      },
    ],
  });
}
