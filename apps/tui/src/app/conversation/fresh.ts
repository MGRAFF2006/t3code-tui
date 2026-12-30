/** `/clear`: with the next message the agent begins anew. What was said stays here, the agent sees nothing of it. */
import type { Action } from "../types.ts";
import { needing } from "../rights.ts";
import { deskOf, type Desk } from "./types.ts";

type Where = Pick<Desk, "app" | "ref">;

/** For as long as the program runs, also while another thread is open. */
const armed = new WeakMap<object, Set<string>>();
const keyOf = ({ ref }: Where) => `${ref.environmentId}:${ref.threadId}`;

export const beginsAnew = (desk: Where) => armed.get(desk.app.client)?.has(keyOf(desk)) === true;

export function setFresh(desk: Where, on: boolean): void {
  const threads = armed.get(desk.app.client) ?? new Set<string>();
  armed.set(desk.app.client, threads);
  if (on) threads.add(keyOf(desk));
  else threads.delete(keyOf(desk));
  desk.app.redraw("data");
}

/** Typed or chosen a second time, it takes itself back. */
export function toggleFresh(desk: Desk): void {
  const { app, handle } = desk;
  if (beginsAnew(desk)) {
    setFresh(desk, false);
    app.say("The agent goes on with everything that was said.");
  } else if (handle.get().canStartFresh) setFresh(desk, true);
  else app.fail("The agent cannot begin anew here. /new starts a new thread.");
}

export const freshActions: ReadonlyArray<Action> = needing(
  { "thread.fresh": "orchestration:operate" },
  [
    {
      id: "thread.fresh",
      name: (app) => {
        const desk = deskOf(app);
        return desk && beginsAnew(desk) ? "Keep what was said" : "Clear what the agent remembers";
      },
      terms: ["context", "fresh", "session", "restart", "new", "forget", "tokens"],
      where: ["conversation"],
      on: "thread",
      when: (app) => {
        const desk = deskOf(app);
        return desk !== null && (beginsAnew(desk) || desk.handle.get().canStartFresh);
      },
      run: (app) => {
        const desk = deskOf(app);
        if (desk) toggleFresh(desk);
      },
    },
  ],
);
