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

export function createGuideOrder(app: App, ref: PullRequestRef): GuideOrder {
  const guide = app.client.reviewGuide(ref);
  const name = `review-order:${ref.host}/${ref.repository}#${ref.number}`;
  let isChosen = app.kept.read(name) === "guide";
  let before = guide.get();
  let stopCounting: (() => void) | null = null;
  const count = () => {
    stopCounting = app.clock.later(SECOND, () => {
      app.redraw("data");
      count();
    });
  };
  const follow = () => {
    const now = guide.get();
    if (now.writingSince !== null && stopCounting === null) count();
    else if (now.writingSince === null) {
      stopCounting?.();
      stopCounting = null;
    }
    if (before.writingSince !== null && now.writingSince === null) {
      if (now.failed !== null) app.fail(`There is no new review guide: ${now.failed}`);
      else if (now.guide)
        app.whenQuiet(`The review guide is ready.${isChosen ? "" : " o shows it."}`);
    }
    before = now;
    app.redraw("data");
  };
  const stop = guide.subscribe(follow);
  follow();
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
    : `There is no review guide: ${failed}`;
}

export function mayWrite({ unavailable, canWrite, writingSince }: ReviewGuideState): Possible {
  if (unavailable !== null) return unavailable;
  if (!canWrite) return "Your access to this machine does not allow it.";
  return writingSince === null || "An agent writes one already.";
}

export function askToWrite(app: App, guide: ReviewGuide, number: number): void {
  const { writer, failed, guide: old } = guide.get();
  confirmed(
    app,
    `Write a review guide for #${number}?`,
    [
      `${writer ?? "The model set for review guides"} reads the whole change and writes it.`,
      "That uses your plan, takes some minutes and goes on when you close this.",
      ...(old ? ["The one there is stays until then."] : []),
      ...(failed === null ? [] : [`The last try gave none: ${failed}`]),
    ].join(" "),
    "Write it",
    () => void app.act(() => guide.write(), { say: "An agent writes the review guide." }),
  );
}
