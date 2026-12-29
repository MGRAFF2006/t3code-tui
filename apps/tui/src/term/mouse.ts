import type { MouseReport } from "./parser.ts";
import type { MouseEvent } from "./types.ts";

const DOUBLE_CLICK = 400;
const BUTTONS = ["left", "middle", "right", null] as const;

/** Turns reports into events and counts clicks on the same cell. */
export function createMouse(now: () => number) {
  let last = { time: -Infinity, x: -1, y: -1, button: -1, clicks: 0 };
  return (report: MouseReport): MouseEvent | null => {
    const { code, x, y } = report;
    const common = {
      type: "mouse" as const,
      x: Math.max(0, x),
      y: Math.max(0, y),
      shift: (code & 4) !== 0,
      ctrl: (code & 16) !== 0,
    };
    // Extra buttons and sideways scrolling have no use here.
    if (code >= 128) return null;
    if ((code & 64) !== 0) {
      const direction = code & 3;
      if (direction > 1 || report.released) return null;
      return {
        ...common,
        action: direction === 0 ? "wheel-up" : "wheel-down",
        button: null,
        clicks: 0,
      };
    }
    const button = BUTTONS[code & 3]!;
    if ((code & 32) !== 0)
      return {
        ...common,
        action: button === null ? "move" : "drag",
        button,
        clicks: button === null ? 0 : last.clicks,
      };
    if (report.released) return { ...common, action: "release", button, clicks: last.clicks };
    const time = now();
    const again =
      last.button === (code & 3) &&
      last.x === x &&
      last.y === y &&
      time - last.time <= DOUBLE_CLICK;
    last = { time, x, y, button: code & 3, clicks: again ? (last.clicks % 3) + 1 : 1 };
    return { ...common, action: "press", button, clicks: last.clicks };
  };
}
