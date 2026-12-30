/** What stands in place of the hints: results, failures and what a second Ctrl+C will do. */
import { withoutNumbers } from "../../client/sentence.ts";
import type { Clock } from "../types.ts";

const SHOWN_MS = 4_000;

export interface Notice {
  readonly text: string;
  readonly kind: "said" | "failed" | "armed";
  /** Try again after a failure, or what the second press does. */
  readonly run: (() => void) | null;
  /** What counts as the second press. */
  readonly key: string;
  /** What `^R` does after a failure. */
  readonly does: string;
  /** It went away and nobody pressed the key for it. */
  readonly dropped: () => void;
  /** Until the next key, and in full. */
  readonly stays: boolean;
  /** The same for a row of this width. */
  readonly fits: ((room: number) => string) | null;
  /** Whether what was announced is still there to be done. */
  readonly still: () => boolean;
}

export interface Feedback {
  readonly notice: () => Notice | null;
  readonly show: (notice: Partial<Notice> & Pick<Notice, "text" | "kind">) => void;
  /** This sentence stands there now. */
  readonly says: (text: string) => boolean;
  /** `taken`: its key was pressed. */
  readonly clear: (taken?: boolean) => void;
}

export function createFeedback(clock: Clock, redraw: () => void): Feedback {
  let current: Notice | null = null;
  let stop: (() => void) | null = null;
  /** An offer behind `^R` that a line until the next key covers. It comes back after that. */
  let under: Notice | null = null;
  const fade = () => {
    stop = clock.later(SHOWN_MS, () => {
      clear();
      redraw();
    });
  };
  const clear = (taken = false) => {
    stop?.();
    stop = null;
    const gone = current;
    current = under;
    under = null;
    if (current !== null) fade();
    if (!taken) gone?.dropped();
  };
  return {
    notice: () => current,
    says: (text) => current?.text === withoutNumbers(text),
    clear,
    show: (notice) => {
      const covers = notice.stays === true && current?.kind === "said" && current.run !== null;
      const kept = covers ? current : notice.stays ? under : null;
      if (covers) current = null;
      if (under !== kept) under?.dropped();
      under = null;
      clear();
      under = kept;
      current = {
        run: null,
        key: "ctrl+c",
        does: "tries again",
        stays: false,
        fits: null,
        still: () => true,
        dropped: () => {},
        ...notice,
        text: withoutNumbers(notice.text),
      };
      if (notice.kind === "failed" || notice.stays) {
        redraw();
        return;
      }
      fade();
      redraw();
    },
  };
}
