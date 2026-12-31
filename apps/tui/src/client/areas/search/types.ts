import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { Signal, ThreadRef, ThreadRow } from "../../types.ts";

/**
 * `name`: the title holds the words together. `phrase`: a message does. `title`: anything else about the thread, and the
 * one message that says more than the name of a project. `message`: other messages. `rest`: what the desktop app cuts off.
 */
export type SearchPlace = "name" | "phrase" | "title" | "message" | "rest";

/** The best title, to rank threads against commands with T3's own rule. */
export interface FoundTitle {
  readonly score: number;
  readonly quality: number;
  readonly groupQuality: number;
  /** Every word begins one of the title. Then commands are not looked for with a typo in them. */
  readonly strong: boolean;
}

export interface SearchHit {
  readonly place: SearchPlace;
  readonly row: ThreadRow;
  /** Set when the thread is listed because of a message in it. */
  readonly snippet: string | null;
  /** For `ThreadHandle.reveal`. */
  readonly messageId: MessageId | null;
}

export interface SearchState {
  readonly query: string;
  /** In the order of the desktop app. */
  readonly hits: ReadonlyArray<SearchHit>;
  readonly title: FoundTitle | null;
  /** Titles are searched at once. Messages follow while this is true. */
  readonly pending: boolean;
  /** Messages were looked at too. Words that are too short for that are only looked for in titles. */
  readonly inMessages?: boolean;
  readonly problem: string | null;
}

/** Finds threads by title and by what was written in them, also threads the overview does not hold. */
export interface Search extends Signal<SearchState> {
  /** Messages need a word of three letters or more. `fits`: a command has these words, so no typo is forgiven here. */
  set(query: string, fits?: boolean): void;
  /** The person went to this thread from here. T3 puts it first the next time for the same words. */
  picked(ref: ThreadRef, query: string): void;
  close(): void;
}

export interface SearchArea {
  /** `open` is the thread somebody is in. */
  search(open?: ThreadRef | null): Search;
}
