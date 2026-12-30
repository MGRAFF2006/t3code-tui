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

type Order = "pause" | "resume" | "clear";
const KEYS: Readonly<Record<Order, string>> = { pause: "p", resume: "r", clear: "x" };

/** At once and never into the queue: there it would wait until the goal is met. */
function order({ app, box, handle, reader }: Desk, words: Order): void {
  // A message takes the files of the box along.
  if (box.files().length > 0) return app.fail("Send or remove the files in the box first.");
  reader.toEnd();
  void app.act(() => handle.send(`/goal ${words}`, "send"));
}

/** `/goal pause` and `/goal clear` in the box while the agent works towards it. */
export function goalOrder(
  desk: Desk,
  text: string,
): { readonly words: string; readonly run: () => void } | null {
  const { goal, running } = desk.handle.get();
  const words = /^\/goal\s+(pause|clear)$/iu.exec(text.trim())?.[1]?.toLowerCase();
  if (goal?.state !== "active" || !running) return null;
  if (words !== "pause" && words !== "clear") return null;
  return { words: `stop and ${words} the goal`, run: () => order(desk, words) };
}

export function openGoal(desk: Desk): void {
  const { app, handle } = desk;
  const { goal } = handle.get();
  if (goal === null) return;
  const tell = (words: Order) => ({
    key: KEYS[words],
    label: words,
    run: () => {
      app.closeSheets();
      order(desk, words);
    },
  });
  app.open({
    kind: "text",
    title: goal.label,
    status: goal.usage ?? "",
    foot: () => "A message that begins with /goal sets another one",
    keys: [
      ...(goal.canPause ? [tell("pause")] : []),
      ...(goal.canResume ? [tell("resume")] : []),
      ...(goal.canClear ? [tell("clear")] : []),
    ],
    lines: (width) => paragraph(goal.text, width, goal.state === "active" ? {} : { style: QUIET }),
  });
}
