/** Stands in place of everything while no machine is connected, and says what to do about it. */
import {
  clickedRow,
  drawRows,
  movePick,
  PICK_START,
  type PickState,
  sizedPick,
} from "../../ui/blocks/sheet.ts";
import { answerRow } from "../../ui/blocks/sheet.ts";
import { bold, paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { Result } from "../../client/types.ts";
import type { App, Page } from "../types.ts";

export function askForLink(app: App, done: () => void): void {
  app.open({
    kind: "ask",
    title: "Pair with a machine",
    placeholder: "The link that `t3 pair` prints there",
    about:
      "On the other machine run `t3 pair`, or open Settings, Connections there. The link works once.",
    enter: "pair",
    run: (text) => {
      const link = text.trim();
      if (!URL.canParse(link)) return "This is not a link. It starts with https:// or http://";
      void app.busy("Pairing", app.client.pair(link)).then((result) => {
        if (result.ok) {
          app.say("Paired. This machine is remembered.");
          done();
        } else app.fail(result.message);
      });
      return null;
    },
  });
}

export function createConnectPage(app: App, initial: string | null): Page {
  let pick: PickState = PICK_START;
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
  const choices = [
    {
      key: "1",
      label: "Look again",
      note: "for T3 Code on this machine",
      run: () => attempt("Looking for T3 Code on this machine", () => app.client.connectLocal()),
    },
    {
      key: "2",
      label: "Sign in here",
      note: "asks T3 Code on this machine for new access",
      run: () => attempt("Signing in", () => app.client.signInLocal()),
    },
    {
      key: "3",
      label: "Pair",
      note: "with another machine, by its link",
      run: () => askForLink(app, () => app.leave(page)),
    },
  ];
  const rows = choices.map(({ key, label, note }) => answerRow(key, label.padEnd(12), note));

  const page: Page = {
    key: "connect",
    title: () => ({ text: "Connect" }),
    places: () => ["connect", "read"],
    hints: () => [
      { keys: "1 2 3", label: "choose" },
      "page.step",
      { id: "page.enter", label: "choose" },
      "page.back",
      "app.quit",
    ],
    status: () => ({ left: [], right: [] }),
    foot: () => [],
    moves: {
      step: (by) => {
        pick = movePick(pick, rows.length, by);
        app.redraw();
      },
      enter: () => {
        if (pick.mark !== null) choices[pick.mark]?.run();
      },
    },
    event: (event) => {
      if (event.type !== "key") return false;
      const choice = choices.find(({ key }) => key === event.key);
      choice?.run();
      return choice !== undefined;
    },
    body: (surface, view) => {
      const { width, height } = surface;
      const said = paragraph(
        working ? "One moment." : (problem ?? "No machine is connected yet."),
        width,
        { style: QUIET },
      );
      const y = Math.max(0, Math.floor((height - said.length - rows.length - 2) / 2));
      surface.text(3, y, [bold(working ? "Connecting" : "T3 Code is not connected")]);
      said.forEach((line, index) => surface.line(y + 1 + index, line));
      pick = sizedPick(pick, rows.length, rows.length);
      drawRows(
        surface.sub({ x: 0, y: y + said.length + 2, width, height: rows.length }),
        pick,
        rows,
        {
          focused: view.focused,
          empty: "",
          onWheel: () => {},
          onClick: (index) => {
            pick = clickedRow(pick, index);
            choices[index]?.run();
          },
        },
      );
      return { above: 0, below: 0 };
    },
  };
  return page;
}
