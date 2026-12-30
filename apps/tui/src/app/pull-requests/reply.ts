import type { PullRequest } from "../../client/areas/pulls/types.ts";
import type { DiscussedThread } from "./pull-parts.ts";
import type { Target } from "./writing.ts";

/** Answers in a discussion on a line. Also for the review. */
export const replyTarget = (pull: PullRequest, thread: DiscussedThread): Target => ({
  key: `reply:${thread.id}`,
  label: `Reply to ${thread.remarks[0]?.author ?? "somebody"}`,
  placeholder: "What do you answer?",
  enter: "reply",
  needed: "Write the reply first, or leave with Esc.",
  send: (text) => pull.reply(thread.id, text),
  said: "Replied.",
});
