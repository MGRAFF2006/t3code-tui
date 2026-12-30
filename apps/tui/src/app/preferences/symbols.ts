/** Which symbols the font has. Asked once, because a terminal cannot tell. */
import { hasOpened } from "../connect/known.ts";
import { waiting } from "../threads/state.ts";
import type { App } from "../types.ts";

const PLAIN = "● ✓ ✗ ? ! ◷";
const ICONS = "\uf111 \uf00c \uf00d \uf128 \uf132 \uf017";

/** Asked once, when the first list is there. A terminal cannot say which font it has. */
export function askForSymbols(app: App): void {
  if (app.settings().symbols !== null) return;
  const choose = (symbols: "plain" | "nerd") => () => app.change({ symbols });
  app.open({
    kind: "choose",
    title: "Which row looks right? Icons need a Nerd Font",
    low: true,
    answers: [
      { key: "1", label: `${PLAIN}   `, note: "plain symbols", run: choose("plain") },
      { key: "2", label: `${ICONS}   `, note: "icons", run: choose("nerd") },
    ],
    closed: () => {
      // Esc keeps the plain ones, and the question does not come again.
      queueMicrotask(() => {
        if (app.settings().symbols === null) app.change({ symbols: "plain" });
      });
    },
  });
}

/** So long nobody typed and nothing was said. */
const CALM_MS = 5_000;

/**
 * Waits until a thread was opened once, because before that the list is there to find the work, and then for a calm moment
 * in the list: it hides a part of it, and a key meant for something else must not answer it.
 */
export function askWhenListed(app: App): void {
  let stop = () => {};
  let isTimed = false;
  /** Since when every machine is there. */
  let whole: number | null = null;
  const look = () => {
    if (app.settings().symbols !== null) {
      stop();
      return;
    }
    const { hosts, threads, freshness } = app.overview();
    const isWhole = freshness === "live" && hosts.every(({ phase }) => phase === "connected");
    whole = isWhole ? (whole ?? app.clock.now()) : null;
    if (!hasOpened(app) || isTimed) return;
    const calm = whole === null ? 0 : Math.min(app.calmFor(), app.clock.now() - whole);
    if (
      calm >= CALM_MS &&
      app.page().key === "threads" &&
      threads.length > 0 &&
      waiting(app.overview()).length === 0
    ) {
      stop();
      askForSymbols(app);
      return;
    }
    isTimed = true;
    app.clock.later(Math.max(1_000, CALM_MS - calm), () => {
      isTimed = false;
      look();
    });
  };
  stop = app.client.overview.subscribe(look);
  look();
}
