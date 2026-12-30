/** Opens a page whose code is only read when somebody wants it. */
import type { App, Page } from "./types.ts";

const onTheWay = new Set<Promise<void>>();

export function openLate(app: App, page: () => Promise<Page>): void {
  const opening = page()
    // Only its code was read, which takes no time that anybody goes on in.
    .then((made) => app.anyway(() => app.push(made)))
    .finally(() => onTheWay.delete(opening));
  onTheWay.add(opening);
}

/** For tests, which press the next key at once. */
export async function lateOnesOpened(): Promise<void> {
  while (onTheWay.size > 0) await Promise.all(onTheWay);
}
