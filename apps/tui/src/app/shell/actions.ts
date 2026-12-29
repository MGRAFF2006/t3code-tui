/** What works on every page. */
import { nextForYou } from "../threads/state.ts";
import { listFits, listWidth } from "./layout.ts";
import type { Action, App } from "../types.ts";

const quitWords = "^C again quits. The agents keep running.";
const STEP = 2;

function goOn(app: App): { readonly words: string; readonly run: () => void } | null {
  const retry = app.retry();
  if (retry) return { words: "try again", run: retry };
  const own = app.page().goOn?.();
  if (own) return own;
  const { hosts } = app.overview();
  const refused = hosts.find((host) => host.signIn);
  if (refused)
    return {
      words: "sign in",
      run: () =>
        void app.busy(
          `Signing in to ${refused.label}`,
          app.act(() => app.client.signInLocal(), { say: `Signed in to ${refused.label}.` }),
        ),
    };
  const lost = hosts.filter((host) => host.phase !== "connected" && host.phase !== "connecting");
  if (lost.length === 0) return null;
  return {
    words: "try now",
    run: () => {
      for (const host of lost) app.client.retry(host.environmentId);
      app.say(`Trying ${lost.map((host) => host.label).join(", ")} again.`);
    },
  };
}

const widen = (app: App, columns: number, by: number) => {
  const now = listWidth(columns, app.settings().listWidth);
  app.change({ listWidth: listWidth(columns, now + by) });
};

export const shellActions = (columns: () => number): ReadonlyArray<Action> => [
  {
    id: "app.next",
    name: "Next thread that needs you",
    keys: ["ctrl+g"],
    hint: "next",
    help: "next that needs you",
    when: (app) => nextForYou(app) !== null || "No thread needs you and none has news.",
    run: (app) => {
      const row = nextForYou(app);
      if (row) app.openThread(row.ref);
    },
  },
  {
    id: "app.goOn",
    name: (app) => {
      const words = goOn(app)?.words ?? "go on";
      return words[0]!.toUpperCase() + words.slice(1);
    },
    terms: ["retry", "resume", "reconnect"],
    keys: ["ctrl+r"],
    hint: (app) => goOn(app)?.words ?? "go on",
    help: "go on: retry, resume, reconnect",
    when: (app) => goOn(app) !== null || "There is nothing to go on with.",
    run: (app) => goOn(app)?.run(),
  },
  {
    id: "app.stop",
    name: (app) =>
      app
        .page()
        .stop?.()
        ?.words.replace(/^\^C again (.)/u, (_, first: string) => first.toUpperCase())
        .replace(/\.$/u, "") ?? "",
    keys: ["ctrl+c"],
    shown: "^C^C",
    hint: "stop",
    help: "stop the agent, or quit",
    when: (app) => app.page().stop?.() != null,
    run: (app, key) => {
      const stop = app.page().stop?.();
      if (!stop) return;
      if (key === undefined) stop.run();
      else app.arm(stop.words, stop.run, stop.still);
    },
  },
  {
    id: "app.leave",
    keys: ["ctrl+c"],
    when: (app) => app.page().stop?.() == null,
    run: (app) => app.arm(quitWords, app.quit, () => true),
  },
  {
    id: "app.undo",
    name: "Undo",
    keys: ["ctrl+z"],
    hint: "undo",
    help: "undo",
    when: (app) => app.undo.possible() || "There is nothing to undo.",
    run: (app) => app.undo.run(),
  },
  {
    id: "app.quit",
    name: "Quit",
    keys: ["ctrl+q"],
    hint: "quit",
    help: "quit, agents go on",
    run: (app) => app.quit(),
  },
  {
    id: "list.width",
    keys: ["+", "-"],
    shown: "+ -",
    help: "width of the thread list",
    where: ["list", "read"],
    when: (app) =>
      (listFits(columns()) && !app.settings().listHidden) ||
      "The list only has a width beside a page.",
    run: (app, key) => widen(app, columns(), key === "-" ? -STEP : STEP),
  },
  {
    id: "list.wider",
    name: "Make the thread list wider",
    when: (app) => listFits(columns()) && !app.settings().listHidden,
    run: (app) => widen(app, columns(), STEP),
  },
  {
    id: "list.narrower",
    name: "Make the thread list narrower",
    when: (app) => listFits(columns()) && !app.settings().listHidden,
    run: (app) => widen(app, columns(), -STEP),
  },
  {
    id: "list.hide",
    name: (app) => (app.settings().listHidden ? "Show the thread list" : "Hide the thread list"),
    terms: ["sidebar"],
    keys: ["w"],
    help: "hide or show the thread list",
    where: ["list", "read"],
    when: () => listFits(columns()) || "Here the list has the whole screen. Esc goes to it.",
    run: (app) => {
      const listHidden = !app.settings().listHidden;
      app.change({ listHidden });
      app.say(
        listHidden
          ? "Thread list hidden. Esc still goes to it, w brings it back."
          : "Thread list shown.",
      );
    },
  },
];
