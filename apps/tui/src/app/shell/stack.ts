/** The pages that are open, and whether the keys are in the list, in the page on top or in the one it stands beside. */
import type { Page } from "../types.ts";

interface Entry {
  readonly page: Page;
  /** Where the keys go back to when it closes. */
  readonly from: "list" | "page";
}

/** `before`: the page before the one on top, which only stands beside it. */
export type Focus = "list" | "page" | "before";

export interface Stack {
  readonly focus: () => Focus;
  readonly top: () => Page | null;
  readonly before: () => Page | null;
  /** The page the keys are in, or come back to from the list. */
  readonly front: () => Page | null;
  readonly push: (page: Page) => void;
  /** Puts it on top and leaves the keys where they are. */
  readonly pushBeside: (page: Page) => void;
  /** Closes everything and shows this page instead. */
  readonly replace: (page: Page) => void;
  readonly find: (key: string) => Page | null;
  readonly pages: () => ReadonlyArray<Page>;
  /** Closes a page and those above it. */
  readonly leave: (page: Page) => void;
  readonly back: () => void;
  readonly toList: () => void;
  readonly toPage: () => boolean;
  /** To the page on top, or to the one before it. */
  readonly toSide: (side: "page" | "before") => void;
}

export function createStack(): Stack {
  let entries: Array<Entry> = [];
  let focus: Focus = "list";
  let side: "page" | "before" = "page";
  const top = () => entries.at(-1)?.page ?? null;
  const before = () => entries.at(-2)?.page ?? null;
  const front = () => (side === "before" ? before() : null) ?? top();
  const toSide = (next: "page" | "before") => {
    side = next === "before" && entries.length < 2 ? "page" : next;
    focus = side;
  };
  const drop = (page: Page) => {
    const known = entries.find((entry) => entry.page.key === page.key);
    if (known) leave(known.page);
  };
  const leave = (page: Page) => {
    const at = entries.findIndex((entry) => entry.page === page);
    if (at < 0) return;
    const closed = entries.slice(at);
    entries = entries.slice(0, at);
    for (const entry of closed.toReversed()) entry.page.close?.();
    side = "page";
    if (entries.length === 0) focus = "list";
    // Only what stood beside it is gone.
    else if (focus === "before" && closed.length === 1) focus = "page";
    else if (focus !== "list") focus = closed[0]!.from;
  };
  return {
    focus: () => (entries.length === 0 ? "list" : focus),
    top,
    before,
    front,
    push: (page) => {
      drop(page);
      // What only stood beside makes room, so that the new one opens from where the keys are.
      if (side === "before") leave(top()!);
      entries.push({ page, from: entries.length === 0 || focus === "list" ? "list" : "page" });
      toSide("page");
    },
    pushBeside: (page) => {
      drop(page);
      const now = focus;
      entries.push({ page, from: "page" });
      toSide("before");
      if (now === "list") focus = now;
    },
    replace: (page) => {
      const closed = entries;
      entries = [{ page, from: "list" }];
      toSide("page");
      for (const entry of closed.toReversed()) entry.page.close?.();
    },
    pages: () => entries.map(({ page }) => page),
    find: (key) => entries.find((entry) => entry.page.key === key)?.page ?? null,
    leave,
    back: () => {
      const page = front();
      if (!page || focus === "list") return;
      if (page.stays && page === entries[0]!.page) focus = "list";
      else leave(page);
    },
    toList: () => {
      focus = "list";
    },
    toPage: () => {
      if (entries.length === 0) return false;
      toSide(side);
      return true;
    },
    toSide,
  };
}
