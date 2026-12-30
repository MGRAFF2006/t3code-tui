/** The review guide in the table: read the changes in its order, back by file, and have one written. */
import type { Action, App } from "../types.ts";
import { pullPage, reviewPage } from "./pull-actions.ts";
import { openReview } from "./review.ts";
import { askToWrite, hasGuide, mayWrite } from "./review-guide.ts";

const guideOf = (app: App) => pullPage(app)?.guide ?? reviewPage(app)?.guide ?? null;

export const guideActions: ReadonlyArray<Action> = [
  {
    id: "review.order",
    name: (app) => (reviewPage(app)?.isByGuide() ? "Show the changes by file" : "Review guide"),
    terms: ["pr", "tour", "stops", "order"],
    keys: ["o"],
    atOnce: true,
    where: ["review:read", "pull:read"],
    on: "pull",
    hint: "by guide, by file",
    help: "by review guide, by file",
    when: (app) => {
      const guide = guideOf(app);
      return guide === null ? false : hasGuide(guide.get());
    },
    run: (app) => {
      const review = reviewPage(app);
      const pull = pullPage(app);
      if (review) review.setByGuide(!review.isByGuide());
      else if (pull) openReview(app, pull.pull.get().ref, { byGuide: true });
    },
  },
  {
    id: "review.guide",
    name: "Write a review guide",
    terms: ["pr", "tour", "explain", "agent"],
    on: "pull",
    when: (app) => {
      const guide = guideOf(app);
      return guide === null ? false : mayWrite(guide.get());
    },
    run: (app) => {
      const guide = guideOf(app);
      const pull = (pullPage(app) ?? reviewPage(app))?.pull;
      if (guide && pull) askToWrite(app, guide, pull.get().ref.number);
    },
  },
];
