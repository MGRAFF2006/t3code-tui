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

/** Waits until a thread was opened once: before that the list is there to find the work. Whoever is already doing something is not disturbed. */
export function askWhenListed(app: App): void {
  let stop = () => {};
  const look = () => {
    // It hides a part of the list, so it waits until nobody else does.
    if (
      !hasOpened(app) ||
      app.overview().threads.length === 0 ||
      waiting(app.overview()).length > 0
    )
      return;
    stop();
    // Keys typed while the program started belong to the list, not to this question.
    app.clock.later(300, () => {
      if (app.page().key === "threads" && app.isFree()) askForSymbols(app);
    });
  };
  stop = app.client.overview.subscribe(look);
  look();
}
