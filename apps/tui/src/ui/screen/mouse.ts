/** Finds who a mouse event is for. A press owns everything until its release, wherever the pointer goes. */
import type { MouseEvent } from "../../term/types.ts";
import type { HitArea } from "./surface.ts";

const inside = ({ rect }: HitArea, { x, y }: MouseEvent) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

export class MouseRouter {
  private held: HitArea | null = null;

  /** `areas` in drawing order. Returns whether someone took the event. */
  send(event: MouseEvent, areas: ReadonlyArray<HitArea>): boolean {
    const tell = (area: HitArea) =>
      area.onMouse({ ...event, x: event.x - area.x, y: event.y - area.y }) !== false;
    if (event.action === "drag" || event.action === "release") {
      const held = this.held;
      if (event.action === "release") this.held = null;
      return held !== null && tell(held);
    }
    for (let i = areas.length - 1; i >= 0; i--) {
      const area = areas[i]!;
      if (!inside(area, event) || !tell(area)) continue;
      if (event.action === "press") this.held = area;
      return true;
    }
    return false;
  }
}
