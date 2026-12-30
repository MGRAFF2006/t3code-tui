/** Stands in place of everything while no machine is connected, and says what to do about it. */
import type { Result } from "../../client/types.ts";
import { type Choice, createChoices } from "../shell/choices.ts";
import type { App, Page } from "../types.ts";

export function askForLink(app: App, done: () => void, typed = ""): void {
  const from = app.page();
  app.open({
    kind: "ask",
    title: "Pair with a machine",
    placeholder: "The link that `t3 pair` prints there",
    about:
      "On the other machine run `t3 pair`, or open Settings, Connections there. The link works once.",
    enter: "pair",
    text: typed,
    run: (text) => {
      const link = text.trim();
      if (!URL.canParse(link)) return "This is not a link. It starts with https:// or http://";
      void app.busy("Pairing", app.client.pair(link)).then((result) => {
        if (result.ok) {
          app.say("Paired. This machine is remembered.");
          done();
        } else {
          // What was typed is there again, unless somebody went on to something else.
          if (app.isFree() && app.page() === from) askForLink(app, done, link);
          app.fail(result.message);
        }
      });
      return null;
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
      label: "Pair",
      note: "with another machine, by its link",
      run: () => askForLink(app, () => app.leave(page)),
    },
  ];

  const page = createChoices(app, {
    key: "connect",
    title: "Connect",
    heading: () => (working ? "Connecting" : "T3 Code is not connected"),
    text: () => (working ? "One moment." : (problem ?? "No machine is connected yet.")),
    choices: () => choices,
  });
  return page;
}
