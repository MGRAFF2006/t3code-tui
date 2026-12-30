/** What the agent works towards over several turns: a word in the rule above the box, and all of it in a sheet. */
import type { Goal } from "../../client/areas/next/types.ts";
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Span } from "../../ui/types.ts";
import type { Desk } from "./types.ts";

const LEAST = 12;

/** Behind what else is said there, as long as it says enough of the goal. */
export function goalWords(goal: Goal | null, room: number): ReadonlyArray<Span> {
  if (goal === null || room < LEAST + 8) return [];
  const name = goal.state === "active" ? "Goal" : goal.state === "met" ? "Goal met" : "Goal paused";
  return [quiet(`${name}: ${shorten(goal.text.replace(/\s+/gu, " "), room - name.length - 2)}`)];
}

export function openGoal({ app, box, handle, reader }: Desk): void {
  const { goal } = handle.get();
  if (goal === null) return;
  const tell = (words: "resume" | "clear", label: string) => ({
    key: words === "resume" ? "r" : "x",
    label,
    run: () => {
      app.closeSheets();
      // A message takes the files of the box along.
      if (box.files().length > 0) return app.fail("Send or remove the files in the box first.");
      reader.toEnd();
      void app.act(() => handle.send(`/goal ${words}`, "send"));
    },
  });
  app.open({
    kind: "text",
    title: goal.label,
    status: goal.usage ?? "",
    foot: () => "A message that begins with /goal sets another one",
    keys: [
      ...(goal.canResume ? [tell("resume", "resume")] : []),
      ...(goal.canClear ? [tell("clear", "clear")] : []),
    ],
    lines: (width) => paragraph(goal.text, width, goal.state === "active" ? {} : { style: QUIET }),
  });
}
