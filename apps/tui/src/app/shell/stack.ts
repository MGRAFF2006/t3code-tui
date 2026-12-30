/** The pages that are open, and whether the keys are in the list or in the page on top. */
import type { Page } from "../types.ts";

interface Entry {
  readonly page: Page;
  /** Where the keys go back to when it closes. */
  readonly from: "list" | "page";
}

export interface Stack {
  readonly focus: () => "list" | "page";
  readonly top: () => Page | null;
  readonly before: () => Page | null;
  readonly push: (page: Page) => void;
  /** Closes everything and shows this page instead. */
  readonly replace: (page: Page) => void;
  readonly find: (key: string) => Page | null;
  readonly pages: () => ReadonlyArray<Page>;
  /** Closes a page and those above it. */
  readonly leave: (page: Page) => void;
  readonly back: () => void;
  readonly toList: () => void;
  readonly toPage: () => boolean;
}

export function createStack(): Stack {
  let entries: Array<Entry> = [];
  let focus: "list" | "page" = "list";
  const top = () => entries.at(-1)?.page ?? null;
  const leave = (page: Page) => {
    const at = entries.findIndex((entry) => entry.page === page);
    if (at < 0) return;
    const closed = entries.slice(at);
    entries = entries.slice(0, at);
    for (const entry of closed.toReversed()) entry.page.close?.();
    if (focus === "page") focus = entries.length === 0 ? "list" : closed[0]!.from;
  };
  return {
    focus: () => (entries.length === 0 ? "list" : focus),
    top,
    before: () => entries.at(-2)?.page ?? null,
    push: (page) => {
      const known = entries.find((entry) => entry.page.key === page.key);
      if (known) leave(known.page);
      entries.push({ page, from: entries.length === 0 ? "list" : focus });
      focus = "page";
    },
    replace: (page) => {
      const closed = entries;
      entries = [{ page, from: "list" }];
      focus = "page";
      for (const entry of closed.toReversed()) entry.page.close?.();
    },
    pages: () => entries.map(({ page }) => page),
    find: (key) => entries.find((entry) => entry.page.key === key)?.page ?? null,
    leave,
    back: () => {
      const page = top();
      if (!page || focus === "list") return;
      if (page.stays && entries.length === 1) focus = "list";
      else leave(page);
    },
    toList: () => {
      focus = "list";
    },
    toPage: () => {
      if (entries.length === 0) return false;
      focus = "page";
      return true;
    },
  };
}
