import type { SendResult } from "../../types.ts";

export interface Goal {
  readonly text: string;
  readonly state: "active" | "paused" | "met";
  /** T3's words for it, such as "Goal hit a usage limit". */
  readonly label: string;
  /** "12k tokens · 4m · 3 checks" */
  readonly usage: string | null;
  /** By sending `/goal pause`, which also stops the turn. */
  readonly canPause: boolean;
  /** By sending `/goal resume`. */
  readonly canResume: boolean;
  /** By sending `/goal clear`. */
  readonly canClear: boolean;
}

/** How a thread can go on. The state is in `OpenThread`. */
export interface NextActions {
  /** Sends the message of a turn that failed once more, with the model that is set now. It shows as a new message. */
  retryTurn(): Promise<SendResult>;
  /** Not this one again. The next turn can bring another. */
  dismissSuggestedPrompt(): void;
}
