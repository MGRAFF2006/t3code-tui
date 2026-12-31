/** What works on every page. */
import { shownKey } from "../keys.ts";
import { count } from "../format.ts";
import { needsAccess } from "../connect/known.ts";
import { nextForYou } from "../threads/state.ts";
import { listFits, listWidth } from "./layout.ts";
import type { Action, App } from "../types.ts";

const quitWords = (key: string) => `${shownKey(key)} again quits. The agents keep running.`;
const STEP = 2;

function goOn(app: App): { readonly words: string; readonly run: () => void } | null {
  const retry = app.retry();
  if (retry) return { words: "try again", run: retry };
  const own = app.page().goOn?.();
  if (own) return own;
  const { hosts } = app.overview();
  const refused = hosts.find((host) => host.signIn && host.local);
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
  // Another try changes nothing there.
  const away = lost.filter((host) => !needsAccess(host));
  if (away.length === 0)
    return { words: "connect again", run: () => app.table.run("connect.machine") };
  return {
    words: "try now",
    run: () => {
      for (const host of away) app.client.retry(host.environmentId);
      app.say(`Trying ${away.map((host) => host.label).join(", ")} again.`);
    },
  };
}

const widen = (app: App, columns: number, by: number) => {
  const now = listWidth(columns, app.settings().listWidth);
  app.change({ listWidth: listWidth(columns, now + by) });
};

/** As many as T3's other apps have keys for. */
const PLACES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const toPlace = (place: number): Action => ({
  id: `thread.place${place}`,
  name: `Go to thread ${place}`,
  terms: ["jump", "number"],
  needsKey: true,
  when: (app) => {
    const { length } = app.listed();
    return (
      length >= place ||
      (length === 0 ? "The list has no threads." : `The list has only ${count(length, "thread")}.`)
    );
  },
  run: (app) => {
    const row = app.listed()[place - 1];
    if (row) app.openThread(row.ref);
  },
});

export const shellActions = (columns: () => number): ReadonlyArray<Action> => [
  {
    id: "app.next",
    name: "Next thread that needs you",
    keys: ["ctrl+g"],
    hint: "next",
    help: "next that needs you",
    when: (app) => {
      const next = nextForYou(app);
      return "none" in next ? next.none : true;
    },
    run: (app) => {
      const next = nextForYou(app);
      if (!("none" in next)) app.openThread(next.ref);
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
    help: "retry, resume, reconnect",
    when: (app) => goOn(app) !== null || "There is nothing to go on with.",
    run: (app) => goOn(app)?.run(),
  },
  {
    id: "app.backward",
    name: "Go back",
    terms: ["previous", "last thread", "history", "navigate"],
    keys: ["alt+left"],
    shown: "Alt+←",
    when: (app) => app.trail.possible(-1) || "There is nothing before this.",
    run: (app) => app.trail.go(-1),
  },
  {
    id: "app.forward",
    name: "Go forward",
    terms: ["next", "history", "navigate"],
    keys: ["alt+right"],
    shown: "Alt+→",
    when: (app) => app.trail.possible(1) || "There is nothing after this.",
    run: (app) => app.trail.go(1),
  },
  {
    id: "app.stop",
    name: (app) => app.page().stop?.()?.name ?? "",
    keys: ["ctrl+c"],
    shown: "^C^C",
    hint: "stop",
    help: "stop, in the list quit",
    when: (app) => {
      const stop = app.page().stop?.();
      return stop ? (stop.blocked ?? true) : false;
    },
    run: (app, key) => {
      const stop = app.page().stop?.();
      if (!stop) return;
      if (key === undefined) stop.run();
      else app.arm(`${stop.name}? ^C again does it.`, stop.run, stop.still);
    },
  },
  {
    id: "app.leave",
    keys: ["ctrl+c"],
    when: (app) => app.page().stop?.() == null,
    run: (app) => {
      if (app.page().places().includes("list")) app.arm(quitWords("ctrl+c"), app.quit, () => true);
      else app.say(`Nothing runs. ${app.table.keyOf(app.table.find("app.quit")!)} quits.`);
    },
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
    // From Ctrl+K it was chosen by its name already.
    run: (app, key) => {
      if (key === undefined || app.settings().quits === "once") app.quit();
      else app.arm(quitWords(key), app.quit, () => true, key);
    },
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
    help: "hide or show the list",
    where: ["list", "read"],
    when: () => listFits(columns()) || "Here the list has the whole screen. Esc goes to it.",
    run: (app) => {
      const listHidden = !app.settings().listHidden;
      app.change({ listHidden });
      if (listHidden) app.focusPage();
      // The keys can be in a box now, where w is a letter of the text.
      const isTyping = app.page().line?.()?.focused === true;
      app.say(
        !listHidden
          ? "Thread list shown."
          : isTyping
            ? "Thread list hidden. Esc goes to it, and w there brings it back."
            : "Thread list hidden. Esc still goes to it, w brings it back.",
      );
    },
  },
  ...PLACES.map(toPlace),
];
