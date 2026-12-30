/** One issue to read, with what can be written on it. */
import type { Issue, IssueRef } from "../../client/areas/issues/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import type { App, Page } from "../types.ts";
import { asWhom } from "./as-whom.ts";
import { keepFresh, readAgain } from "./fresh.ts";
import { type IssueAbout, issuePieces } from "./issue-parts.ts";
import { isLong, type Piece } from "./parts.ts";
import { openPullAt } from "./pull-page.ts";
import { createReadingPage } from "./reading-page.ts";
import { createRuns, openRun } from "./runs.ts";
import { createWriting, type Target } from "./writing.ts";

const MINUTE = 60_000;

export interface IssuePage extends Page {
  readonly issue: Issue;
  readonly about: () => IssueAbout | null;
  readonly write: (what: "comment" | "public" | "title" | "text") => void;
}
export const isIssuePage = (page: Page): page is IssuePage => page.places().includes("issue");

export function createIssuePage(app: App, ref: IssueRef): IssuePage {
  const issue = app.client.issue(ref);
  const name = `${ref.host}/${ref.scope}#${ref.key}`;
  const writing = createWriting(app, name, asWhom(app, { ...ref, repository: ref.scope }).short);
  /** Long texts somebody opened. */
  const opens = new Set<string>();
  let changes = 0;
  let known: {
    readonly by: ReadonlyArray<unknown>;
    readonly pieces: ReadonlyArray<Piece<IssueAbout>>;
  } | null = null;
  const runs = createRuns(app, () => {
    const { details } = issue.get();
    return details && { url: details.url, issue: ref };
  });
  const refresh = () => {
    issue.refresh();
    runs.refresh();
  };
  const fresh = keepFresh(app, refresh, issue.get().loading);
  runs.look();
  const stop = issue.subscribe(() => {
    runs.look();
    app.redraw("data");
  });

  const pieces = () => {
    const { details, threads } = issue.get();
    if (!details) return [];
    const now = app.clock.now();
    const by = [details, threads, runs.get(), changes, Math.floor(now / MINUTE)];
    if (!known || by.some((value, index) => value !== known!.by[index]))
      known = {
        by,
        pieces: issuePieces({
          details,
          threads,
          runs: runs.get(),
          now,
          isOpen: (key) => opens.has(key),
        }),
      };
    return known.pieces;
  };
  const longOf = (about: IssueAbout): string | null => {
    if (about.kind === "text") return isLong(issue.get().details?.text ?? "") ? "text" : null;
    return about.kind === "comment" && isLong(about.comment.text) ? about.comment.id : null;
  };
  const comment = (audience: "internal" | "public"): Target => {
    const isPublic = audience === "public";
    const internal = issue.get().details?.can.internalComments === true;
    return {
      key: isPublic ? "comment:public" : "comment",
      label: !internal
        ? `Comment on ${issue.get().details?.number ?? ref.key}`
        : isPublic
          ? "Comment that the customer reads"
          : "Internal comment",
      placeholder: "What do you want to say?",
      enter: "comment",
      needed: "Write the comment first, or leave with Esc.",
      send: (text) => issue.comment(text, ...(internal ? [audience] : [])),
      said: "Commented.",
      after: () => page.awaitEnd(),
    };
  };
  const page = createReadingPage<IssueAbout>(app, {
    place: "issue",
    pieces,
    nothing: () => issue.get().problem ?? "Loading",
    writing,
    answer: () => (issue.get().details?.can.comment ? comment("internal") : null),
    loading: () => issue.get().loading,
    hints: [
      "page.step",
      { id: "app.menu", label: "start work, state" },
      "issue.browser",
      "page.back",
      "page.jump",
    ],
    enterWords: (about) => {
      const long = longOf(about);
      if (long) return opens.has(long) ? "close" : "open";
      return ["link", "pull", "run", "earlier"].includes(about.kind) ? "open" : null;
    },
    enter: (about) => {
      const long = longOf(about);
      if (long) {
        if (!opens.delete(long)) opens.add(long);
        changes += 1;
        return;
      }
      if (about.kind === "earlier")
        void app.act(() => issue.loadEarlier(), { busy: "Reading earlier comments" });
      else if (about.kind === "run") openRun(app, about.run);
      else if (about.kind === "pull") openPullAt(app, ref, about.pull);
      else if (about.kind === "link") {
        const thread = issue.get().threads[about.index];
        if (thread) app.openThread(thread.ref, { over: true });
      }
    },
    kinds: (about) => [...(about?.kind === "comment" ? ["issue-comment"] : []), "issue"],
    status: () => {
      const details = issue.get().details;
      return details?.can.blocked ? [quiet("Only to read")] : [];
    },
    copy: (about) => {
      if (about?.kind === "comment") app.copy(about.comment.text, "Comment");
      else if (about?.kind === "text") app.copy(issue.get().details?.text ?? "", "Description");
      else if (about?.kind === "pull") app.copy(about.pull.url, "Link");
      else app.copy(issue.get().details?.url ?? ref.key, "Link");
    },
  });

  return {
    ...page,
    key: `issue:${name}`,
    issue,
    title: () => {
      const { details } = issue.get();
      return {
        text: details ? `${details.number} ${details.title}` : ref.key,
        where: details?.projectTitle ?? ref.scope,
      };
    },
    write: (what) => {
      const { details } = issue.get();
      if (!details) return;
      if (what === "comment" || what === "public")
        writing.begin(comment(what === "public" ? "public" : "internal"));
      else if (what === "title")
        writing.begin({
          key: "title",
          label: "Title",
          placeholder: "What it is about, in a line",
          enter: "save",
          text: details.title,
          multiline: false,
          needed: "It needs a title.",
          send: (title) => issue.edit({ title }),
          said: "Renamed.",
        });
      else
        writing.begin({
          key: "text",
          label: "Description",
          placeholder: "What happens, and what should happen",
          enter: "save",
          text: details.text,
          send: (text) => issue.edit({ text }),
          said: "Changed.",
        });
    },
    goOn: () => readAgain(app, issue.get().problem !== null, refresh),
    shown: () => {
      runs.refresh();
      fresh.shown();
    },
    hidden: fresh.hidden,
    close: () => {
      fresh.hidden();
      writing.leave();
      stop();
      runs.close();
      issue.close();
    },
  };
}

export function openIssue(app: App, ref: IssueRef): IssuePage {
  const page = createIssuePage(app, ref);
  app.push(page);
  return page;
}
