/**
 * Words that are switched on and off one after the other while the machine takes the whole list each time. What was meant
 * counts from the key on, until the machine shows it, so a second key does not begin with what the first one changes.
 */
export function createTicks(
  read: () => ReadonlyArray<string>,
  write: (all: ReadonlyArray<string>, on: boolean) => Promise<boolean>,
) {
  interface Meant {
    readonly on: boolean;
    answered: boolean;
  }
  const meant = new Map<string, Meant>();
  let last: Promise<unknown> = Promise.resolve();
  const now = (): ReadonlyArray<string> => {
    const there = read();
    for (const [word, { on, answered }] of meant)
      if (answered && there.includes(word) === on) meant.delete(word);
    return [
      ...there.filter((word) => meant.get(word)?.on !== false),
      ...[...meant].flatMap(([word, { on }]) => (on && !there.includes(word) ? [word] : [])),
    ];
  };
  return {
    now,
    turn: (word: string, on: boolean): void => {
      const mine: Meant = { on, answered: false };
      meant.set(word, mine);
      last = last.then(async () => {
        const isTaken = await write(now(), on);
        mine.answered = true;
        if (!isTaken && meant.get(word) === mine) meant.delete(word);
      });
    },
  };
}
