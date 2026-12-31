/** Where the person is: pages, the sheets above them, and every way from one to another. */
import type { T3Client, ThreadRef } from "../../client/types.ts";
import { shorten } from "../../ui/text/cells.ts";
import { noteWork } from "../connect/known.ts";
import { createConversation } from "../conversation/page.ts";
import { createLinkedThread } from "../environments/linked-thread.ts";
import type { Settings } from "../settings.ts";
import type { App, OpenOptions, Page, Sheet } from "../types.ts";
import type { Offer } from "./after-frame.ts";
import { type Been, createBeen } from "./been.ts";
import { createHere } from "./here.ts";
import { besideFits } from "./layout.ts";
import { storeOf } from "../half-written.ts";
import { type OpenSheet, openSheet } from "./sheets.ts";
import { createStack, type Stack } from "./stack.ts";
import { createWorks, type Works } from "./works.ts";

/** Cells for the name of what came late. */
const LATE = 40;

export const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;

type Ways = Pick<
  App,
  | "openKey"
  | "openThread"
  | "push"
  | "pushBeside"
  | "toBeside"
  | "back"
  | "toList"
  | "focusPage"
  | "leave"
  | "open"
  | "closeSheet"
  | "closeSheets"
  | "anyway"
  | "here"
  | "isFree"
  | "history"
  | "trail"
>;

export interface Moving {
  /** What pages can do of it. */
  readonly ways: Ways;
  readonly stack: Stack;
  readonly been: Been;
  readonly works: Works;
  /** The page the keys go to, sheets aside. */
  readonly active: () => Page;
  readonly sheets: () => ReadonlyArray<OpenSheet>;
  /** Takes one away that was left or answered. */
  readonly cancel: (open: OpenSheet) => void;
  /** Another number after each change of the page the keys go to. */
  readonly visitNow: () => number;
  /** A key or a click went somewhere. An answer to a sheet belongs to who asked. */
  readonly used: () => void;
}

export function createMoving(host: {
  readonly client: T3Client;
  readonly app: () => App;
  /** The list of threads, below all pages. */
  readonly list: () => Page;
  /** The bar of the list goes to this thread. */
  readonly along: (key: string) => void;
  readonly settings: () => Settings;
  readonly columns: () => number;
  readonly redraw: (reason?: "input" | "data") => void;
  readonly whenQuiet: (text: string, offer?: Offer) => void;
  readonly unsaid: Parameters<typeof createWorks>[1];
  /** What was said is about the place before. */
  readonly hush: () => void;
}): Moving {
  const { redraw } = host;
  const stack = createStack();
  const been = createBeen(host.client);
  let sheets: ReadonlyArray<OpenSheet> = [];
  let visited: ReadonlyArray<string> = [];
  let uses = 0;
  const active = (): Page => (stack.focus() === "list" ? host.list() : stack.front()!);
  let lastActive: Page | null = null;
  let visits = 0;
  const visitNow = () => {
    if (lastActive !== active()) visits += 1;
    lastActive = active();
    return visits;
  };

  const here = createHere({
    page: active,
    sheets: () => sheets,
    visit: visitNow,
    uses: () => uses,
    keyOf,
    quietly: (text) => host.app().whenQuiet(text),
  });
  const works = createWorks(here, host.unsaid);
  /** What comes late waits behind a key, in place of standing in front of somebody who went on. */
  const late = (name: string, run: () => void, dropped = () => {}) => {
    host.whenQuiet(`“${shorten(name, LATE)}” came late.`, { does: "opens it", run, dropped });
    redraw("data");
  };
  const close = () => {
    const closed = sheets;
    sheets = [];
    for (const { sheet } of closed) sheet.closed?.();
    redraw();
  };

  /** The bar of the list goes along with the open thread, also when it is left again before anything was drawn. */
  const following = (change: () => void) => {
    const before = ways.openKey();
    change();
    const now = ways.openKey();
    // The one that was open already counts too, once the keys are in it.
    if (now !== null && (now !== before || stack.focus() !== "list")) host.along(now);
  };
  const goTo = (ref: ThreadRef, { over = false, aside = false, find }: OpenOptions): void => {
    const app = host.app();
    close();
    noteWork(app, true);
    const { hosts } = app.overview();
    const from = active().through?.() ?? active().thread?.()?.environmentId;
    const isKnown = hosts.some(({ environmentId }) => environmentId === ref.environmentId);
    if (!isKnown && from !== undefined && from !== ref.environmentId) {
      app.push(createLinkedThread(app, from, ref));
      return;
    }
    const key = keyOf(ref);
    const known = stack.find(`thread:${key}`);
    if (known && known === stack.front() && find === undefined) {
      stack.toPage();
      known.opened?.();
    } else {
      const page = createConversation(app, ref, {
        ...(find && { find }),
        ...(aside && host.settings().children === "beside" && { place: "beside" as const }),
      });
      if (over || aside) stack.push(page);
      else stack.replace(page);
    }
    visited = [key, ...visited.filter((each) => each !== key)].slice(0, 50);
    redraw();
  };

  const ways: Ways = {
    openKey: () => {
      const ref = stack.top()?.thread?.();
      return ref ? keyOf(ref) : null;
    },
    openThread: (ref, options = {}) => {
      if (!works.may()) {
        const title = host.app().rowOf(ref)?.title ?? "The thread";
        late(title, () => ways.openThread(ref, options));
        return;
      }
      works.step(() => following(() => goTo(ref, options)));
    },
    push: (page) => {
      if (!works.may()) {
        late(page.title().text, () => ways.push(page), page.close);
        return;
      }
      works.step(() => {
        close();
        been.opened(page);
        following(() => stack.push(page));
      });
      redraw();
    },
    pushBeside: (key, make) => {
      const top = stack.top();
      const isFree = top === stack.front() || top?.key === key;
      if (top === null || !isFree || !besideFits(host.columns())) return;
      if (top.key !== key && top.place !== undefined && top.place !== "main") return;
      stack.pushBeside(make());
      redraw();
    },
    toBeside: (key) => {
      if (stack.top()?.key !== key || stack.front() === stack.top()) return false;
      stack.toSide("page");
      redraw();
      return true;
    },
    back: () => {
      works.step(() => {
        if (!active().back?.()) following(stack.back);
      });
      redraw();
    },
    toList: () => {
      if (works.may()) works.step(stack.toList);
      redraw();
    },
    focusPage: () => {
      works.step(() => following(() => void stack.toPage()));
      redraw();
    },
    leave: (page) => {
      works.step(() => following(() => stack.leave(page)));
      redraw();
    },
    open: (sheet: Sheet) => {
      if (!works.may()) {
        const { title } = sheet;
        const name = typeof title === "string" ? title : title.map(({ text }) => text).join("");
        late(name.trim(), () => ways.open(sheet), sheet.closed);
        return;
      }
      // Its keys have to be seen, and what was said is about the place before.
      host.hush();
      // A sheet can open one more, not a third.
      works.step(() => {
        sheets = [
          ...sheets.slice(0, 1),
          openSheet(
            sheet,
            sheet.kind === "ask" ? storeOf(host.app(), sheet, sheets[0]?.sheet ?? null) : null,
          ),
        ];
      });
      redraw();
    },
    closeSheet: (sheet: Sheet) => {
      const others = sheets.filter((each) => each.sheet !== sheet);
      if (others.length === sheets.length) return;
      works.step(() => {
        sheets = others;
      });
      sheet.closed?.();
      redraw();
    },
    closeSheets: () => {
      if (works.may()) works.step(close);
    },
    anyway: works.anyway,
    here,
    isFree: () => sheets.length === 0,
    history: { keys: () => visited },
    trail: {
      possible: (by) => been.next(by) !== null,
      go: (by) => {
        const visit = been.step(by);
        if (!visit) return;
        if (visit.thread) ways.openThread(visit.thread);
        if (visit.action !== null) host.app().table.run(visit.action);
        else ways.focusPage();
      },
    },
  };

  return {
    ways,
    stack,
    been,
    works,
    active,
    sheets: () => sheets,
    cancel: (open) => {
      sheets = sheets.filter((each) => each !== open);
      open.sheet.closed?.();
      redraw();
    },
    visitNow,
    used: () => {
      if (sheets.length === 0) uses += 1;
    },
  };
}
