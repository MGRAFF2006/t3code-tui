/** Stands in place of everything while no machine is connected, and says what to do about it. */
import type { Result } from "../../client/types.ts";
import { onceFree } from "../once-free.ts";
import { type Choice, createChoices } from "../shell/choices.ts";
import type { App, Page } from "../types.ts";
import { pair } from "./paired.ts";
import { openConnect } from "./sheet.ts";

export function askForLink(app: App, done: () => void, typed = ""): void {
  app.open({
    kind: "ask",
    title: "Pair with a machine",
    fleeting: true,
    placeholder: "The link that `t3 pair` prints there",
    about:
      "On the other machine run `t3 pair`, or open Settings, Connections there. The link works once.",
    enter: "pair",
    text: typed,
    run: (text) => {
      const link = text.trim();
      if (!URL.canParse(link)) return "This is not a link. It starts with https:// or http://";
      return app
        .enter(() => pair(app, link), { busy: "Pairing" })
        .then((refused) => {
          if (refused === null) onceFree(app, done);
          return refused;
        });
    },
  });
}

export function createConnectPage(app: App, initial: string | null): Page {
  let problem = initial;
  let working = false;

  const attempt = (words: string, run: () => Promise<Result>) => {
    if (working) return;
    working = true;
    problem = null;
    void app.busy(words, run()).then((result) => {
      working = false;
      if (result.ok) app.leave(page);
      else problem = result.message;
      app.redraw();
    });
  };
  const choices: ReadonlyArray<Choice> = [
    {
      label: "Look again",
      note: "for T3 Code on this machine",
      run: () => attempt("Looking for T3 Code on this machine", () => app.client.connectLocal()),
    },
    {
      label: "Sign in here",
      note: "asks T3 Code on this machine for new access",
      run: () => attempt("Signing in", () => app.client.signInLocal()),
    },
    {
      label: "Another machine",
      note: "over SSH, or by a link from there",
      run: () => openConnect(app),
    },
  ];

  const connected = () => app.overview().hosts.filter(({ phase }) => phase === "connected").length;
  const before = connected();
  const stop = app.client.overview.subscribe(() => {
    if (connected() > before && app.page() === page) app.leave(page);
  });
  const body = createChoices(app, {
    key: "connect",
    title: "Connect",
    // It leaves when a machine is there, except behind something that is open. What it says is true then as well.
    heading: () =>
      connected() > 0
        ? "Connected to T3 Code"
        : working
          ? "Connecting"
          : "Not connected to T3 Code",
    text: () =>
      connected() > 0
        ? "A machine is connected. Esc leads to its threads."
        : working
          ? "One moment."
          : (problem ?? "No machine is connected yet."),
    choices: () => choices,
  });
  const page: Page = { ...body, close: stop };
  return page;
}
