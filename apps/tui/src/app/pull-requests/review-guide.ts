/** The review guide of a pull request: whether the review is in its order, and what is to be said about one. */
import type { Guide, ReviewGuide, ReviewGuideState } from "../../client/areas/guide/types.ts";
import type { PullRequestRef } from "../../client/areas/pulls/types.ts";
import { confirmed } from "../confirm.ts";
import type { App, Possible } from "../types.ts";

const SECOND = 1_000;

export interface GuideOrder {
  readonly guide: ReviewGuide;
  /** What the review is in the order of. null: by file. */
  readonly shown: () => Guide | null;
  /** Holds for this pull request, also the next time. */
  readonly choose: (on: boolean) => void;
  readonly close: () => void;
}

/** What became of a guide while a page of its pull request is open. A try can fail before anybody saw it at work. */
export function tellNews(
  app: App,
  before: ReviewGuideState,
  now: ReviewGuideState,
  isNamed = true,
): void {
  if (before.loading) return;
  if (now.failed !== null && now.failedAt !== before.failedAt)
    app.fail(`The review guide was not written. ${now.failed}`);
  else if (now.guide && now.guide.at !== before.guide?.at)
    app.whenQuiet(`The review guide is ready.${isNamed ? " o shows it." : ""}`);
}

/** Calls `news` with every change of a guide, and draws the page again. */
export function followGuide(
  app: App,
  guide: ReviewGuide,
  news: (before: ReviewGuideState, now: ReviewGuideState) => void,
): () => void {
  let before = guide.get();
  return guide.subscribe(() => {
    const now = guide.get();
    news(before, now);
    before = now;
    app.redraw("data");
  });
}

export function createGuideOrder(app: App, ref: PullRequestRef): GuideOrder {
  const guide = app.client.reviewGuide(ref);
  const name = `review-order:${ref.host}/${ref.repository}#${ref.number}`;
  let isChosen = app.kept.read(name) === "guide";
  let stopCounting: (() => void) | null = null;
  const count = () => {
    stopCounting = app.clock.later(SECOND, () => {
      app.redraw("data");
      count();
    });
  };
  /** The time an agent has been writing goes on by itself. */
  const look = (now: ReviewGuideState) => {
    if (now.writingSince !== null && stopCounting === null) count();
    else if (now.writingSince === null) {
      stopCounting?.();
      stopCounting = null;
    }
  };
  const stop = followGuide(app, guide, (before, now) => {
    look(now);
    tellNews(app, before, now, !isChosen);
  });
  look(guide.get());
  return {
    guide,
    shown: () => (isChosen ? guide.get().guide : null),
    choose: (on) => {
      isChosen = on;
      const problem = app.kept.write(name, on ? "guide" : null);
      if (problem !== null) app.fail(problem);
    },
    close: () => {
      stop();
      stopCounting?.();
      guide.close();
    },
  };
}

/** Whether there is one to show, or why not. */
export function hasGuide(state: ReviewGuideState): Possible {
  const { guide, loading, problem, unavailable, writingSince, failed } = state;
  if (guide) return true;
  if (unavailable !== null) return unavailable;
  if (loading) return "T3 still looks whether there is a review guide.";
  if (writingSince !== null) return "An agent still writes the review guide.";
  if (problem !== null) return problem;
  return failed === null
    ? "Nobody asked for a review guide yet. “Write a review guide” does."
    : "The last try gave none. “Write a review guide” says why.";
}

export function mayWrite(state: ReviewGuideState): Possible {
  const { unavailable, noWriter, canWrite, writingSince } = state;
  if (unavailable !== null) return unavailable;
  if (noWriter !== null) return noWriter;
  if (!canWrite) return "Your access to this machine does not allow it.";
  return writingSince === null || "An agent writes one already.";
}

export function askToWrite(app: App, guide: ReviewGuide, number: number): void {
  const { writer, failed, guide: old } = guide.get();
  confirmed(
    app,
    `Write a review guide for #${number}?`,
    [
      `${writer ?? "An agent of this machine"} reads the whole change and writes it.`,
      "That uses your plan, takes some minutes and goes on when you close this.",
      ...(old ? ["The one there is stays until then."] : []),
      ...(failed === null ? [] : [`The last try gave none: ${failed}`]),
    ].join(" "),
    "Write it",
    () => void app.act(() => guide.write(), { say: "An agent writes the review guide." }),
  );
}
