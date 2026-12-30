/** Which symbols the font has. Asked once, because a terminal cannot tell. */
import { whenCalm } from "../calm.ts";
import { hasOpened } from "../connect/known.ts";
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

/** Waits until a thread was opened once, because before that the list is there to find the work. */
export function askWhenListed(app: App): void {
  whenCalm(
    app,
    () => {
      if (app.settings().symbols !== null) return null;
      const { hosts, freshness } = app.overview();
      return (
        hasOpened(app) && freshness === "live" && hosts.every(({ phase }) => phase === "connected")
      );
    },
    () => askForSymbols(app),
  );
}
