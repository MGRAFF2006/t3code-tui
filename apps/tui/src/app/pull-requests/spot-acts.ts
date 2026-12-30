/** What a row of the review guide says about itself, and what Enter and copying do on it. */
import { type Desk, goToFile } from "../diff/desk.ts";
import type { Spot } from "./guide-rows.ts";
import { askAbout, workOn } from "./pull-ask.ts";
import type { ReviewDesk } from "./review-desk.ts";

export interface SpotActs {
  /** Stands below the changes, where a comment would be written. */
  readonly foot: string;
  readonly enter: { readonly words: string; readonly run: () => void } | null;
  readonly copy: { readonly text: string; readonly name: string } | null;
}

/** A question of the guide goes to an agent as it stands there. */
function ask({ app, pull }: ReviewDesk, title: string, question: string): void {
  const { details, ref } = pull.get();
  if (!details) return;
  const known = { ...details, ref };
  askAbout(app, {
    known,
    context: ` stop “${title}” of its review guide.`,
    question,
    start: (text) => workOn(app, known, pull, text),
  });
}

export function spotActs(review: ReviewDesk, spot: Spot): SpotActs {
  switch (spot.kind) {
    case "stop": {
      const stop = review.order?.shown()?.stops[spot.stop];
      return {
        foot: "Comments go on lines of code. n goes on.",
        enter: null,
        copy: stop ? { text: `${stop.title}\n\n${stop.summary}`, name: "Stop" } : null,
      };
    }
    case "rest":
      return { foot: "No stop of the guide names these files.", enter: null, copy: null };
    case "excerpt":
      return {
        foot: "Enter goes to these lines.",
        enter: { words: "go there", run: () => void review.goToExcerpt(spot.excerpt) },
        copy: { text: spot.excerpt.path, name: "Path" },
      };
    case "question":
      return {
        foot: "Enter asks an agent exactly this.",
        enter: { words: "ask an agent", run: () => ask(review, spot.title, spot.text) },
        copy: { text: spot.text, name: "Question" },
      };
    case "elsewhere":
      return {
        foot: "Enter goes to the file at its stop.",
        // The helpers of the diff page only touch what a review has too.
        enter: {
          words: "go there",
          run: () => goToFile(review as unknown as Desk, spot.file),
        },
        copy: null,
      };
    case "note":
      return {
        foot: "Its line is not in the changes any more.",
        enter: null,
        copy: { text: spot.note.text, name: "Note" },
      };
  }
}
