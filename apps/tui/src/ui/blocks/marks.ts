/**
 * What the bar was on in this frame. Lists and sheets say it while they draw, and the program asks afterwards, so that
 * it notices when a row went away under the bar.
 */
export interface Marked {
  readonly key: string;
  /** Whether a row is still there. */
  readonly has: (key: string) => boolean;
}

let noted: Marked | null = null;

/** `rows` is only asked when the bar went to another row. */
export function noteMark(
  key: string | null,
  rows: () => ReadonlyArray<{ readonly key: string }>,
): void {
  noted = key === null ? null : { key, has: (each) => rows().some((row) => row.key === each) };
}

/** What was noted since the last time. */
export function takeMark(): Marked | null {
  const taken = noted;
  noted = null;
  return taken;
}
