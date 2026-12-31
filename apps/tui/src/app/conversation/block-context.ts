/** What blocks need to know about the page around them. */
import type { AgentRow } from "../../client/areas/agents/types.ts";
import type { Subagent } from "./arrange.ts";
import type { Opens } from "./opens.ts";
import type { Pictures } from "./pictures.ts";
import type { Refused } from "./refused.ts";

export interface BlockContext {
  readonly now: number;
  /** The clock times are written on, 24 or 12 hours: a kept block shows the old one. */
  readonly clock: string;
  readonly isPlain: boolean;
  /** Letters and Enter act on the rows. While the cursor is in the box they do not, so no row promises it. */
  readonly isReading: boolean;
  readonly opens: Opens;
  /** The folder of the project, which paths leave out. */
  readonly folder: string | null;
  /** Nothing goes on until the person answers. */
  readonly waiting: boolean;
  /** What the machine of the thread is called. */
  readonly machine: string;
  /** The key that opens the changes, once there is a page for them. */
  readonly diffKey: string | null;
  readonly agentOf: (entry: Subagent) => AgentRow | null;
  readonly refused: Refused;
  readonly pictures: Pictures;
  /** Shows formulas as text. Without it they stay as they were written. */
  readonly formula: ((tex: string) => string | null) | undefined;
  /** Rows the conversation has on the screen. */
  readonly room: number;
}
