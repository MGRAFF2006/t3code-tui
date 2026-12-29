import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { Signal, ThreadRow } from "../../types.ts";

export interface SearchHit {
  readonly row: ThreadRow;
  /** Set when the thread is listed because of a message in it. */
  readonly snippet: string | null;
  /** For `ThreadHandle.reveal`. */
  readonly messageId: MessageId | null;
}

export interface SearchState {
  readonly query: string;
  /** Titles, branches and projects first, then messages: the order of the other T3 clients. */
  readonly hits: ReadonlyArray<SearchHit>;
  /** Titles are searched at once. Messages follow while this is true. */
  readonly pending: boolean;
  readonly problem: string | null;
}

/** Finds threads by title and by what was written in them, also threads the overview does not hold. */
export interface Search extends Signal<SearchState> {
  /** Messages need a word of three letters or more. */
  set(query: string): void;
  close(): void;
}

export interface SearchArea {
  search(): Search;
}
