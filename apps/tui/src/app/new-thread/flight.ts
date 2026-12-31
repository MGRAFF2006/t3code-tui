/**
 * A message that starts a thread and is on its way. Its text has left the box, and what is typed meanwhile is not part
 * of it. Both stay on the disk until it is known what came of it, so that neither a failure nor a quit loses a word.
 */
import type { ThreadRef } from "../../client/types.ts";
import { NOWHERE } from "../half-written.ts";
import type { App } from "../types.ts";
import {
  type Begun,
  type Flight,
  flightOf,
  flights,
  keepChoices,
  putBack,
  together,
} from "./kept.ts";
import { keepUnplaced, unplaced } from "./unplaced.ts";

const NAME = "starting-thread";

export function keepFlight(app: App, flight: Flight): void {
  flights.set(app.client, flight);
  const { begun, typed } = flight;
  app.client.lineDraft(NOWHERE, NAME).set(JSON.stringify({ begun, typed: typed() }));
}
export function endFlight(app: App): void {
  flights.delete(app.client);
  app.client.lineDraft(NOWHERE, NAME).set("");
}

/** Several models hold for one message: each of them costs, so they are chosen anew for the next one. */
export const onlyFirst = (begun: Begun): Begun =>
  begun.several.length > 1 ? { ...begun, model: begun.several[0]!, several: [] } : begun;

/** What was typed for a thread stands in its box when it opens. */
export function handOver(app: App, ref: ThreadRef, text: string): void {
  if (text === "") return;
  const handle = app.client.open(ref);
  handle.draft.set(together(handle.draft.get(), text));
  handle.close();
}

/**
 * After a quit in the middle of a start. The client takes the draft away in the same step in which it stores the
 * message, so as long as the draft is there the message never left.
 */
function recover(app: App, kept: string, isOld = false): void {
  try {
    // Only this file writes it, in one step.
    const { begun: sent, typed } = JSON.parse(kept) as {
      readonly begun: Begun;
      readonly typed: string;
    };
    const begun = isOld ? { ...sent, permissions: null } : sent;
    const draft = app.client.newDraft(begun.environmentId, begun.projectId);
    draft.takeOver();
    const there = draft.get();
    if (there.trim() === "" || !there.includes(begun.text.trim())) {
      putBack(app, onlyFirst(begun), typed);
      return;
    }
    // It can have ended after the text was back on the page and before this was gone.
    const text = there.includes(typed.trim()) ? there : together(there, typed);
    draft.set(text);
    keepChoices(app, begun, { ...begun, text });
  } catch {
    // Damaged, it has nothing to bring back.
  }
}

/** Until 0.3 this stood in files that all windows shared. Which permission was chosen there and which came along nobody knows. */
function fromBefore(app: App): void {
  const { kept, client } = app;
  const begun = kept.read("new-threads");
  if (begun !== null) {
    try {
      for (const each of JSON.parse(begun) as ReadonlyArray<Begun>) {
        const isThere = client
          .newDrafts()
          .some(
            ({ environmentId, projectId, text }) =>
              environmentId === each.environmentId &&
              projectId === each.projectId &&
              text.includes(each.text.trim()),
          );
        if (!isThere) putBack(app, { ...each, permissions: null }, each.text);
      }
    } catch {
      // Damaged, it has nothing to bring back.
    }
    kept.write("new-threads", null);
  }
  const flight = kept.read(NAME);
  if (flight !== null) {
    recover(app, flight, true);
    kept.write(NAME, null);
  }
  const loose = kept.read("new-thread-unplaced");
  if (loose !== null) {
    keepUnplaced(app, together(unplaced(app), loose));
    kept.write("new-thread-unplaced", null);
  }
}

export function recoverFlights(app: App): void {
  if (flightOf(app)) return;
  fromBefore(app);
  for (const kept of app.client.takeLines(NOWHERE, NAME)) recover(app, kept);
}
