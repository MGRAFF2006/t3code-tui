/** A page that only asks where to go from here, for the moments when there is nothing else to show. */
import {
  answerRow,
  clickedRow,
  drawRows,
  movePick,
  PICK_START,
  type PickState,
  sizedPick,
} from "../../ui/blocks/sheet.ts";
import { bold, paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { App, Page } from "../types.ts";

export interface Choice {
  readonly label: string;
  readonly note: string;
  readonly run: () => void;
}

/** The first choice is marked, so Enter takes it. The numbers take the others. */
export function createChoices(
  app: App,
  input: {
    readonly key: string;
    readonly title: string;
    readonly heading: () => string;
    readonly text: () => string;
    /** Asked again for each frame. */
    readonly choices: () => ReadonlyArray<Choice>;
  },
): Page {
  const { key, title, heading, text, choices } = input;
  let pick: PickState = PICK_START;
  return {
    key,
    title: () => ({ text: title }),
    places: () => [key, "read"],
    hints: () => {
      const all = choices();
      return [
        ...(all.length > 0
          ? [
              { keys: all.map((_, index) => index + 1).join(" "), label: "choose" },
              "page.step",
              { id: "page.enter", label: "choose" },
            ]
          : []),
        "page.back",
        "app.quit",
      ];
    },
    status: () => ({ left: [], right: [] }),
    foot: () => [],
    moves: {
      step: (by) => {
        pick = movePick(pick, choices().length, by);
        app.redraw();
      },
      enter: () => {
        if (pick.mark !== null) choices()[pick.mark]?.run();
      },
    },
    event: (event) => {
      if (event.type !== "key" || !/^[1-9]$/u.test(event.key)) return false;
      const choice = choices()[Number(event.key) - 1];
      choice?.run();
      return choice !== undefined;
    },
    body: (surface, view) => {
      const { width, height } = surface;
      const all = choices();
      const names = Math.max(0, ...all.map(({ label }) => label.length));
      const rows = all.map(({ label, note }, index) =>
        answerRow(String(index + 1), label.padEnd(names), note),
      );
      const said = paragraph(text(), width, { style: QUIET });
      const y = Math.max(0, Math.floor((height - said.length - rows.length - 2) / 2));
      surface.text(3, y, [bold(heading())]);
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
            choices()[index]?.run();
          },
        },
      );
      return { above: 0, below: 0 };
    },
  };
}
