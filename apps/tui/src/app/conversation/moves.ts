/** What the keys of a thread do that are neither text nor an action of their own: moving, changing the place, leaving. */
import type { TerminalEvent } from "../../term/types.ts";
import type { Page } from "../types.ts";
import { boxKey } from "./box-keys.ts";
import type { Finding } from "./finding.ts";
import type { History } from "./history.ts";
import { readsOnly } from "./moved.ts";
import type { Place } from "./place.ts";
import type { Suggesting } from "./suggestions.ts";
import type { Desk, MarkedActs } from "./types.ts";
import type { Visits } from "./visits.ts";

/** For so long somebody may still follow the hint that stood there before. */
const READ_HINT_MS = 1_500;

export function createMoves(
  desk: Desk,
  place: Place,
  parts: {
    readonly finding: Finding;
    readonly history: History;
    readonly suggesting: Suggesting;
    readonly visits: Visits;
    readonly acts: () => MarkedActs;
    readonly arrive: () => void;
  },
): Required<Pick<Page, "before" | "event" | "back" | "moves">> {
  const { app, box, find, go, handle, pastedKey, reader, requests } = desk;
  const { finding, history, suggesting, visits, acts, arrive } = parts;
  const { leaveMode } = finding;
  const { clock } = app;

  return {
    before: (event: TerminalEvent): boolean => {
      arrive();
      // From now on somebody is here, and nothing moves under their hands.
      visits.isHere();
      history.stay();
      place.touched = true;
      if (event.type === "paste" || (event.type === "key" && event.key !== "tab"))
        place.requestTurned = null;
      if (place.where === "request")
        return event.type === "key" ? requests.key(event) : requests.paste(event);
      if (place.where !== "write") return false;
      if (event.type === "paste") {
        if (box.mode()?.kind === "find") return false;
        box.paste(event.text);
        pastedKey.look(event.text);
        suggesting.follow();
        return true;
      }
      if (event.type !== "key") return false;
      return boxKey(desk, event) || suggesting.key(event);
    },
    event: (event) => {
      if (event.type === "key" && place.where === "read" && !event.ctrl && !event.alt) {
        const key = (["y", "n"] as const).find((letter) => letter === event.key);
        if (key === undefined || requests.decisionFor(key) === null) return false;
        const reason = readsOnly(desk);
        if (reason === null) app.say(`Tab first, then ${key}.`);
        else app.fail(reason);
        return true;
      }
      if (event.type !== "paste") return false;
      if (place.where === "request" && requests.paste(event)) return true;
      go("write");
      box.paste(event.text);
      pastedKey.look(event.text);
      return true;
    },
    back: () => {
      if (place.where === "read") {
        if (handle.get().parent === null) place.wentAway = true;
        return false;
      }
      if (finding.leave()) return true;
      if (box.mode() !== null) leaveMode("read");
      else go("read");
      return true;
    },
    moves: {
      step: (by) => {
        if (place.where === "read") reader.step(by);
        else if (box.mode()?.kind === "find") find.go(by < 0 ? "older" : "newer");
      },
      turn: (by) => reader.turn(by),
      edge: (to) => (to === "start" ? history.toStart() : reader.edge(to)),
      jump: (by) => reader.jump(by),
      enter: () => acts().enter?.run(),
      find: () => {
        if (box.mode()?.kind === "find") find.go("older");
        else finding.start();
      },
      other: () => {
        if (box.mode() !== null) {
          leaveMode("read");
          return;
        }
        const waiting = requests.current() !== null && readsOnly(desk) === null;
        const since = place.requestTurned;
        place.requestTurned = null;
        // "Tab write instead" was meant for the box, and the cursor is there by now. Out of it letters would be commands.
        if (place.where === "write" && since?.to === "free") return;
        if (
          place.where === "read" &&
          since?.to === "asked" &&
          clock.now() - since.at < READ_HINT_MS
        ) {
          go("write");
          return;
        }
        if (waiting) requests.noticed();
        if (place.where === "write") go(waiting ? "request" : "read");
        else {
          if (place.where === "request") place.leftSecret = requests.current()?.kind === "secret";
          go(place.where === "read" && waiting ? "request" : "write");
        }
      },
      copy: () => {
        const { copy } = acts();
        if (copy) copy.run();
        else app.say("There is no text to copy here.");
      },
    },
  };
}
