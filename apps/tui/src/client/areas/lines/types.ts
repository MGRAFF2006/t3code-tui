/** Half-written lines that are no message: a comment, a name, a title. Kept like the draft of a thread. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Draft, Signal } from "../../types.ts";

export interface HalfLine {
  readonly name: string;
  readonly text: string;
}

export interface LineArea {
  /** `name` says where the line belongs, as `rename:<thread>`. The text is only what the person typed, never a secret. */
  lineDraft(environmentId: EnvironmentId, name: string): Draft;
  /** What was left under this name, here and by ended windows, the newest first. It is gone from there afterwards. */
  takeLines(environmentId: EnvironmentId, name: string): ReadonlyArray<string>;
  /** Those whose name begins so, by name, also what an ended window left. Never those of one that still runs. */
  lineDrafts(environmentId: EnvironmentId, start: string): Signal<ReadonlyArray<HalfLine>>;
}
