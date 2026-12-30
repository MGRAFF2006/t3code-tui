/** When a message somebody wrote or pasted is too long to stand there in full. */

/** Rows a message may have. */
export const LONG = 24;

/** Whether it may have more, in a terminal of any width. */
export const isLong = (text: string) => text.length > 1_000 || text.split("\n").length > LONG;
