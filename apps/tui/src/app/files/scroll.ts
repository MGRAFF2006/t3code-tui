/** Scrolling through things of different heights without laying all of them out: a file has as many lines as it likes. */

export interface Heights {
  readonly count: number;
  readonly height: (index: number) => number;
}

/** The first thing on the screen, and how many of its rows are above it. */
export interface Top {
  readonly index: number;
  readonly skip: number;
}
export const START: Top = { index: 0, skip: 0 };

/** The top when the last thing stands at the bottom. */
function lastTop({ count, height }: Heights, room: number): Top {
  let left = room;
  for (let index = count - 1; index >= 0; index -= 1) {
    const rows = height(index);
    if (rows >= left) return { index, skip: rows - left };
    left -= rows;
  }
  return START;
}
const isBefore = (one: Top, other: Top) =>
  one.index < other.index || (one.index === other.index && one.skip < other.skip);

export function clamp(items: Heights, top: Top, room: number): Top {
  if (items.count === 0) return START;
  // Far from the end there is nothing to check.
  if (top.index + room < items.count) {
    const skip = Math.min(top.skip, items.height(top.index) - 1);
    return skip === top.skip ? top : { ...top, skip };
  }
  const last = lastTop(items, room);
  return isBefore(last, top) ? last : top;
}

export function scrollBy(items: Heights, top: Top, by: number, room: number): Top {
  let { index } = top;
  let skip = top.skip + by;
  while (skip < 0 && index > 0) {
    index -= 1;
    skip += items.height(index);
  }
  while (index < items.count - 1 && skip >= items.height(index)) {
    skip -= items.height(index);
    index += 1;
  }
  return clamp(items, { index, skip: Math.max(0, skip) }, room);
}

/** Shows the thing, moving no more than needed. Out of sight by more than a screen it comes with a third above it. */
export function reveal(items: Heights, top: Top, index: number, room: number): Top {
  if (index < top.index || (index === top.index && top.skip > 0)) {
    if (top.index - index < room) return clamp(items, { index, skip: 0 }, room);
  } else {
    let used = -top.skip;
    for (let at = top.index; at <= index && used <= room * 2; at += 1) used += items.height(at);
    if (used <= room) return top;
    if (used <= room * 2)
      return scrollBy(items, top, Math.min(used - room, used - items.height(index)), room);
  }
  return scrollBy(items, { index, skip: 0 }, -Math.floor(room / 3), room);
}

/** For a jump: what was out of sight comes with a third of the screen before it, so it is clear where it stands. */
export function jumpTo(items: Heights, top: Top, index: number, room: number): Top {
  const seen = visible(items, top, room).some(
    (each) => each.index === index && each.y >= 0 && each.y + items.height(index) <= room,
  );
  return seen ? top : scrollBy(items, { index, skip: 0 }, -Math.floor(room / 3), room);
}

/** Things on the screen, with the row each begins at. */
export function visible(
  items: Heights,
  top: Top,
  room: number,
): ReadonlyArray<{ readonly index: number; readonly y: number }> {
  const seen: Array<{ readonly index: number; readonly y: number }> = [];
  let y = -top.skip;
  for (let index = top.index; index < items.count && y < room; index += 1) {
    seen.push({ index, y });
    y += items.height(index);
  }
  return seen;
}
