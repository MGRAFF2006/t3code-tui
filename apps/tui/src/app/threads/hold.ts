/** Rows keep their places under somebody who moves or looks for something, and for a moment after that. */
import type { App } from "../types.ts";
import { HOLD_MS } from "./working.ts";

export function createHold(app: App) {
  let until = -Infinity;
  let isTimed = false;
  const look = () => {
    const left = until - app.clock.now();
    isTimed = left > 0;
    if (left > 0) app.clock.later(left, look);
    else app.redraw("data");
  };
  return {
    isOn: () => app.clock.now() < until,
    begin: () => {
      until = app.clock.now() + HOLD_MS;
      if (isTimed) return;
      isTimed = true;
      app.clock.later(HOLD_MS, look);
    },
    end: () => {
      until = -Infinity;
    },
  };
}
