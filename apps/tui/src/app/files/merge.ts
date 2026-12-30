/** Two versions of a text that came from the same one. Pure. */

/** The part of `now` that differs from `base`, as lines from the start and from the end that are the same. */
export function changed(base: ReadonlyArray<string>, now: ReadonlyArray<string>) {
  const most = Math.min(base.length, now.length);
  let start = 0;
  while (start < most && base[start] === now[start]) start += 1;
  let end = 0;
  while (end < most - start && base[base.length - 1 - end] === now[now.length - 1 - end]) end += 1;
  return { start, end };
}

export interface Merged {
  readonly text: string;
  /** Both changed the same lines, so the text has marks where somebody must choose. */
  readonly marks: boolean;
}

/** Puts both changes together. Changes in different places fit; otherwise both stand between marks as Git writes them. */
export function merge(base: string, mine: string, theirs: string): Merged {
  const [from, one, other] = [base.split("\n"), mine.split("\n"), theirs.split("\n")];
  const mineAt = changed(from, one);
  const theirsAt = changed(from, other);
  const mineEnd = from.length - mineAt.end;
  const theirsEnd = from.length - theirsAt.end;
  const [mineLines, theirsLines] = [
    one.slice(mineAt.start, one.length - mineAt.end),
    other.slice(theirsAt.start, other.length - theirsAt.end),
  ];
  // Touching changes count as the same place, because their order would be a guess.
  if (mineEnd < theirsAt.start)
    return {
      text: [
        ...from.slice(0, mineAt.start),
        ...mineLines,
        ...from.slice(mineEnd, theirsAt.start),
        ...theirsLines,
        ...from.slice(theirsEnd),
      ].join("\n"),
      marks: false,
    };
  if (theirsEnd < mineAt.start)
    return {
      text: [
        ...from.slice(0, theirsAt.start),
        ...theirsLines,
        ...from.slice(theirsEnd, mineAt.start),
        ...mineLines,
        ...from.slice(mineEnd),
      ].join("\n"),
      marks: false,
    };
  const { start, end } = changed(one, other);
  if (one.length === other.length && start === one.length) return { text: mine, marks: false };
  return {
    text: [
      ...one.slice(0, start),
      "<<<<<<< yours",
      ...one.slice(start, one.length - end),
      "=======",
      ...other.slice(start, other.length - end),
      ">>>>>>> the agent's",
      ...one.slice(one.length - end),
    ].join("\n"),
    marks: true,
  };
}
