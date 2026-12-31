/** One pull request to read, with what can be written on it. */
import type { ReviewGuide } from "../../client/areas/guide/types.ts";
import type { PullRequest, PullRequestRef, Remark } from "../../client/areas/pulls/types.ts";
import { inked } from "../../ui/blocks/text.ts";
import { browse } from "../browse.ts";
import { count } from "../format.ts";
import { remembered } from "../remembered.ts";
import type { App, Page } from "../types.ts";
import { asWhom } from "./as-whom.ts";
import { sortChecks } from "./checks.ts";
import { readAgain } from "./reading-again.ts";
import { isLong, type Piece } from "./parts.ts";
import { type PullAbout, pullPieces, threadKey } from "./pull-parts.ts";
import { type BegunPart, halfComments, rowsOf, scopeOf } from "./half-comments.ts";
import { createReadingPage } from "./reading-page.ts";
import { replyTarget } from "./reply.ts";
import { askToWrite, followGuide, mayWrite, tellNews } from "./review-guide.ts";
import { type ReviewDrafts, reviewDrafts } from "./review-drafts.ts";
import { openReview } from "./review.ts";
import { createRuns, openRun } from "./runs.ts";
import { createWriting, type Target } from "./writing.ts";

const MINUTE = 60_000;

export interface PullPage extends Page {
  readonly pull: PullRequest;
  readonly drafts: ReviewDrafts;
  readonly guide: ReviewGuide;
  readonly begun: BegunPart;
  readonly about: () => PullAbout | null;
  readonly write: (what: "comment" | "reply" | "edit" | "title" | "text") => void;
}

export const isPullPage = (page: Page): page is PullPage => page.places().includes("pull");

export function createPullPage(app: App, ref: PullRequestRef): PullPage {
  const pull = app.client.pullRequest(ref);
  const guide = app.client.reviewGuide(ref);
  const drafts = reviewDrafts(app, ref);
  const half = halfComments(app, ref);
  const writing = createWriting(app, ref.environmentId, scopeOf(ref), asWhom(app, ref).short);
  const opens = new Map<string, boolean>();
  let changes = 0;
  const drawn = remembered<ReadonlyArray<Piece<PullAbout>>>();
  const runs = createRuns(app, () => {
    const { details } = pull.get();
    return details && { url: details.url, pullRequest: ref };
  });
  const stop = pull.subscribe(() => {
    runs.look();
    app.redraw("data");
  });
  const stopGuide = followGuide(app, guide, (before, now) => {
    // The review says it itself while it is in front.
    if (!app.page().places().includes("review")) tellNews(app, before, now);
  });

  const isOpen = (key: string, otherwise: boolean) => opens.get(key) ?? otherwise;
  const toggle = (key: string, now: boolean) => {
    opens.set(key, !now);
    changes += 1;
  };
  const pieces = () => {
    const { details, threads, stack } = pull.get();
    if (!details) return [];
    const by = [
      details,
      threads,
      stack,
      guide.get(),
      runs.get(),
      changes,
      Math.floor(app.clock.now() / MINUTE),
    ];
    return drawn(by, () =>
      pullPieces({
        details,
        threads,
        guide: guide.get(),
        runs: runs.get(),
        number: ref.number,
        stack,
        now: app.clock.now(),
        isOpen,
      }),
    );
  };

  /** What opens and closes because there is more of it than is shown at first. */
  const longOf = (about: PullAbout): string | null => {
    if (about.kind === "text") return isLong(pull.get().details?.text ?? "") ? "text" : null;
    if (about.kind === "remark") return isLong(about.remark.text) ? about.remark.id : null;
    if (about.kind !== "thread") return null;
    const { remarks, hidden, resolved } = about.thread;
    const hasMore = remarks.length + hidden > 1 || resolved || isLong(remarks[0]?.text ?? "");
    return hasMore ? threadKey(about.thread) : null;
  };

  const comment = (): Target => ({
    key: "comment",
    label: `Comment on #${ref.number}`,
    placeholder: "What do you want to say?",
    enter: "comment",
    needed: "Write the comment first, or leave with Esc.",
    send: (text) => pull.comment(text),
    said: "Commented.",
    after: () => page.awaitEnd(),
  });
  /** What Tab answers: the discussion under the bar, else the pull request. */
  const answer = (): Target | null => {
    const { details } = pull.get();
    if (!details?.can.comment) return null;
    const about = page.about();
    return about?.kind === "thread" ? replyTarget(pull, about.thread) : comment();
  };
  const own = (): Remark | null => {
    const about = page.about();
    if (about?.kind === "remark") return about.remark.editable === null ? null : about.remark;
    if (about?.kind !== "thread") return null;
    // The last one of yours: that is the one somebody wants to correct.
    return about.thread.remarks.findLast(({ editable }) => editable !== null) ?? null;
  };
  const edit = (remark: Remark): Target => ({
    key: `edit:${remark.id}`,
    label: "Change your comment",
    placeholder: "",
    enter: "save",
    text: remark.text,
    needed: "A comment cannot be empty.",
    send: (text) => pull.editRemark(remark.id, remark.editable ?? "issue-comment", text),
    said: "Changed.",
  });

  const page = createReadingPage<PullAbout>(app, {
    place: "pull",
    pieces,
    nothing: () => pull.get().problem ?? "Loading",
    writing,
    answer,
    loading: () => pull.get().loading,
    hints: [
      "page.step",
      "pull.changes",
      { id: "app.menu", label: "review, merge" },
      "pull.browser",
      "page.back",
      "page.jump",
    ],
    enterWords: (about) => {
      if (about.kind === "fold")
        return isOpen(about.key, about.key === "checks" && opensAtStart()) ? "close" : "open";
      const long = longOf(about);
      if (long) return isOpen(long, false) ? "close" : "open";
      if (about.kind === "layer") return about.number === ref.number ? null : "open";
      if (["changes", "commit", "link", "run"].includes(about.kind)) return "open";
      if (about.kind === "guide")
        return guide.get().guide
          ? "open"
          : guide.get().writingSince === null
            ? "see why, try again"
            : null;
      return about.kind === "check" && about.check.url !== null ? "see its log" : null;
    },
    enter: (about) => {
      if (about.kind === "fold")
        toggle(about.key, isOpen(about.key, about.key === "checks" && opensAtStart()));
      else if (longOf(about)) toggle(longOf(about)!, isOpen(longOf(about)!, false));
      else if (about.kind === "changes") openReview(app, ref);
      else if (about.kind === "commit") openReview(app, ref, { commit: about });
      else if (about.kind === "run") openRun(app, about.run);
      else if (about.kind === "layer" && about.number !== ref.number)
        openPull(app, { ...ref, number: about.number });
      else if (about.kind === "guide") {
        if (guide.get().guide) openReview(app, ref, { byGuide: true });
        else {
          const can = mayWrite(guide.get());
          if (can === true) askToWrite(app, guide, ref.number);
          else if (can !== false) app.fail(can);
        }
      } else if (about.kind === "link") {
        const thread = pull.get().threads[about.index];
        if (thread) app.openThread(thread.ref, { over: true });
      } else if (about.kind === "check" && about.check.url !== null) browse(app, about.check.url);
    },
    kinds: (about) => [
      ...(about?.kind === "remark" ? ["remark"] : about?.kind === "thread" ? ["discussion"] : []),
      "pull",
    ],
    status: () => {
      const waiting = drafts.get().comments.length;
      const begun = half.get().length;
      const words = [
        waiting > 0 ? `${count(waiting, "comment")} not submitted` : "",
        begun > 0 ? `${begun} not finished` : "",
      ].filter(Boolean);
      return words.length === 0 ? [] : [inked(words.join(", "), "woke")];
    },
    copy: (about) => {
      if (about?.kind === "remark") app.copy(about.remark.text, "Comment");
      else if (about?.kind === "thread")
        app.copy(about.thread.remarks.map(({ text }) => text).join("\n\n"), "Discussion");
      else if (about?.kind === "text") app.copy(pull.get().details?.text ?? "", "Description");
      else if (about?.kind === "commit") app.copy(about.sha, "Commit");
      else if (about?.kind === "check") app.copy(about.check.url ?? about.check.name, "Check");
      else app.copy(pull.get().details?.url ?? `#${ref.number}`, "Link");
    },
  });
  const opensAtStart = () => sortChecks(pull.get().details?.checks ?? []).loud.length > 0;

  return {
    ...page,
    key: `pull:${ref.host}/${ref.repository}#${ref.number}`,
    pull,
    drafts,
    guide,
    begun: {
      rows: () => rowsOf(half),
      // Its lines are in the changes.
      go: (key) => openReview(app, ref).begun.go(key),
    },
    title: () => {
      const { details } = pull.get();
      const project = app
        .overview()
        .projects.find(
          (each) => each.environmentId === ref.environmentId && each.id === ref.projectId,
        );
      return {
        text: `#${ref.number}${details ? ` ${details.title}` : ""}`,
        where: project?.title ?? ref.repository,
      };
    },
    write: (what) => {
      const { details } = pull.get();
      if (!details) return;
      if (what === "comment") writing.begin(comment());
      else if (what === "reply") {
        const target = answer();
        if (target) writing.begin(target);
      } else if (what === "edit") {
        const remark = own();
        if (remark) writing.begin(edit(remark));
        else app.fail("Only your own comments can be changed.");
      } else if (what === "title")
        writing.begin({
          key: "title",
          label: "Title",
          placeholder: "What it does, in a line",
          enter: "save",
          text: details.title,
          multiline: false,
          needed: "It needs a title.",
          send: (title) => pull.edit({ title }),
          said: "Renamed.",
        });
      else
        writing.begin({
          key: "text",
          label: "Description",
          placeholder: "What it changes, and why",
          enter: "save",
          text: details.text,
          send: (text) => pull.edit({ text }),
          said: "Changed.",
        });
    },
    goOn: () =>
      readAgain(app, pull.get().problem !== null, () => {
        pull.refresh();
        guide.refresh();
        runs.refresh();
      }),
    // Also the first time. A run goes on while somebody looks at it, and this page only knows how it was.
    shown: runs.refresh,
    close: () => {
      // What is in the line stays for the next time.
      writing.leave();
      stop();
      stopGuide();
      runs.close();
      guide.close();
      pull.close();
    },
  };
}

export function openPull(app: App, ref: PullRequestRef): PullPage {
  const page = createPullPage(app, ref);
  app.push(page);
  return page;
}

/** By a link, which a setting can send to the browser. The lists of pull requests always open them here. */
export function followPull(app: App, ref: PullRequestRef, url: string): void {
  if (app.settings().pullLinks === "browser") browse(app, url);
  else openPull(app, ref);
}

/** From an address found on another page of the same machine. */
export function openPullAt(
  app: App,
  from: Pick<PullRequestRef, "environmentId" | "projectId">,
  {
    url,
    repository,
    number,
  }: Pick<PullRequestRef, "repository" | "number"> & { readonly url: string },
): void {
  const { environmentId, projectId } = from;
  followPull(app, { environmentId, projectId, host: new URL(url).host, repository, number }, url);
}
