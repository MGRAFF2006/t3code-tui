/** What can be done with a comment, a discussion or a line of a pull request. */
import type { PullRequest, Remark } from "../../client/areas/pulls/types.ts";
import type { Action, App } from "../types.ts";
import { pickReaction } from "./choices.ts";
import { pullPage, reviewPage } from "./pull-actions.ts";
import type { DiscussedThread } from "./pull-parts.ts";
import { openReview } from "./review.ts";

const pullOf = (app: App): PullRequest | null =>
  pullPage(app)?.pull ?? reviewPage(app)?.pull ?? null;
const threadOf = (app: App): DiscussedThread | null => {
  const about = pullPage(app)?.about();
  if (about?.kind === "thread") return about.thread;
  const note = reviewPage(app)?.note();
  return note?.kind === "thread" ? note.thread : null;
};
const remarkOf = (app: App): Remark | null => {
  const about = pullPage(app)?.about();
  return about?.kind === "remark" ? about.remark : (threadOf(app)?.remarks[0] ?? null);
};
const isMine = (app: App) => reviewPage(app)?.note()?.kind === "mine";
const hasOwn = (app: App) => {
  const about = pullPage(app)?.about();
  const remarks =
    about?.kind === "remark"
      ? [about.remark]
      : about?.kind === "thread"
        ? about.thread.remarks
        : [];
  return remarks.some(({ editable }) => editable !== null);
};
const canReact = (app: App) =>
  remarkOf(app) !== null && pullOf(app)?.get().details?.can.react === true;

function react(app: App): void {
  const pull = pullOf(app);
  const id = remarkOf(app)?.id;
  if (!pull || id === undefined) return;
  const now = () => {
    const all = (pull.get().details?.discussion ?? []).flatMap((each) =>
      each.kind === "thread" ? each.remarks : [each],
    );
    return all.find((remark) => remark.id === id)?.reactions ?? [];
  };
  pickReaction(app, now, (content, on) => pull.react(id, content, on));
}

const REPLY: Omit<Action, "id" | "on"> = {
  name: "Reply",
  terms: ["answer"],
  when: (app) => threadOf(app) !== null && pullOf(app)?.get().details?.can.comment === true,
  run: (app) => {
    pullPage(app)?.write("reply");
    reviewPage(app)?.act.comment();
  },
};

export const discussionActions: ReadonlyArray<Action> = [
  {
    id: "pull.comment",
    // On a discussion `discussion.reply` stands for it in `m`.
    name: (app) => (threadOf(app) ? "" : "Comment"),
    keys: ["i"],
    atOnce: true,
    where: ["pull:read"],
    on: "pull",
    hint: "comment",
    help: "comment, or reply",
    when: (app) => pullPage(app)?.pull.get().details?.can.comment === true,
    run: (app) => pullPage(app)?.write(threadOf(app) ? "reply" : "comment"),
  },
  {
    id: "review.comment",
    name: "Comment on this line",
    keys: ["i"],
    atOnce: true,
    where: ["review:read"],
    on: "review",
    hint: "comment",
    help: "comment on the line",
    when: (app) => {
      const page = reviewPage(app);
      return (
        page !== null &&
        page.hasFile() &&
        !page.isCommit &&
        (page.note()?.kind ?? "guide") === "guide"
      );
    },
    run: (app) => reviewPage(app)?.act.comment(),
  },
  {
    id: "review.edit",
    name: "Change the comment",
    keys: ["e"],
    where: ["review:read"],
    on: "draft-comment",
    help: "change your comment",
    when: isMine,
    run: (app) => reviewPage(app)?.act.edit(),
  },
  {
    id: "review.remove",
    name: "Remove the comment",
    keys: ["x"],
    where: ["review:read"],
    on: "draft-comment",
    hint: "remove",
    help: "remove your comment",
    when: isMine,
    run: (app) => reviewPage(app)?.act.remove(),
  },
  { ...REPLY, id: "discussion.reply", on: "discussion", shown: "i" },
  {
    id: "discussion.resolve",
    name: (app) =>
      threadOf(app)?.resolved ? "Open the discussion again" : "Resolve the discussion",
    terms: ["done", "unresolve"],
    on: "discussion",
    when: (app) => {
      const thread = threadOf(app);
      return thread === null ? false : thread.canResolve || "Your account may not resolve it.";
    },
    run: (app) => {
      const thread = threadOf(app);
      const pull = pullOf(app);
      if (!thread || !pull) return;
      const { id, resolved } = thread;
      void app.act(() => pull.resolve(id, !resolved), {
        say: `${resolved ? "Open again." : "Resolved."} ^Z undoes`,
        undo: () => pull.resolve(id, resolved),
      });
    },
  },
  {
    id: "discussion.show",
    name: "Show the line in the changes",
    terms: ["diff", "code"],
    on: "discussion",
    when: (app) => pullPage(app) !== null && (threadOf(app)?.path ?? null) !== null,
    run: (app) => {
      const thread = threadOf(app);
      const pull = pullOf(app);
      if (thread && pull) openReview(app, pull.get().ref, { at: thread });
    },
  },
  {
    id: "discussion.react",
    name: "React",
    terms: ["emoji"],
    on: "discussion",
    when: canReact,
    run: react,
  },
  {
    id: "remark.edit",
    name: "Change your comment",
    keys: ["e"],
    where: ["pull:read"],
    on: "remark",
    help: "change your comment",
    when: hasOwn,
    run: (app) => pullPage(app)?.write("edit"),
  },
  {
    id: "remark.react",
    name: "React to the comment",
    terms: ["emoji"],
    on: "remark",
    when: canReact,
    run: react,
  },
  {
    id: "review.view",
    name: (app) => (reviewPage(app)?.isViewed() ? "Not viewed yet" : "Mark the file as viewed"),
    terms: ["read", "tick"],
    keys: ["v"],
    where: ["review:read"],
    on: "review",
    hint: "viewed",
    help: "file viewed, and folded",
    when: (app) => {
      const page = reviewPage(app);
      if (!page?.hasFile() || page.isCommit) return false;
      const { details } = page.pull.get();
      return (
        details === null || details.can.markViewed || "This forge does not remember viewed files."
      );
    },
    run: (app) => reviewPage(app)?.act.view(),
  },
  {
    id: "review.all",
    name: "Open or close all files",
    keys: ["a"],
    atOnce: true,
    where: ["review:read"],
    on: "review",
    help: "open or close all files",
    when: (app) => reviewPage(app)?.hasFile() === true,
    run: (app) => reviewPage(app)?.act.allFiles(),
  },
  {
    id: "review.hunk",
    keys: ["shift+n", "shift+p"],
    atOnce: true,
    shown: "N P",
    where: ["review:read"],
    help: "next, previous part of a file",
    when: (app) => reviewPage(app)?.hasFile() === true,
    run: (app, key) => reviewPage(app)?.act.hunk(key === "shift+p" ? -1 : 1),
  },
  {
    id: "review.copyPath",
    name: "Copy path",
    on: "review",
    when: (app) => reviewPage(app)?.hasFile() === true,
    run: (app) => reviewPage(app)?.act.copyPath(),
  },
  {
    id: "review.copyPatch",
    name: "Copy the whole patch",
    on: "review",
    when: (app) => reviewPage(app)?.hasFile() === true,
    run: (app) => reviewPage(app)?.act.copyPatch(true),
  },
];
