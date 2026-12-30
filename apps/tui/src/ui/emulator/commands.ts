/**
 * Where the last command and its output stand, as shells say it with OSC 133: `A` before the prompt, `B` behind it, `C`
 * before the output, `D` at its end. Fish does so by itself, others with the integration of a terminal.
 */

const START = "\x1b]133;";
const MARK = /\x1b\]133;([ABCD])[^\x07\x1b]*(?:\x07|\x1b\\)/gu;

/** Rows from the start of the scrollback, the first and the last one. */
export type Rows = readonly [from: number, to: number];

interface Screen {
  readonly write: (data: string) => void;
  /** The row of the cursor, or null while a program has the whole screen. */
  readonly row: () => number | null;
  readonly text: (row: number) => string;
  readonly last: () => number;
}

export function createCommands(screen: Screen) {
  let prompt: number | null = null;
  let command: { readonly from: number; readonly text: string; to: number | null } | null = null;

  const note = (kind: string) => {
    const row = screen.row();
    if (row === null) return;
    if (kind === "C") {
      const from = prompt ?? Math.max(0, row - 1);
      command = { from, text: screen.text(from), to: null };
      prompt = null;
      return;
    }
    if (command !== null) command.to ??= Math.max(command.from, row - 1);
    if (kind === "B" || (kind === "A" && prompt === null)) prompt = row;
  };

  return {
    /** Writes the output and stops at each mark, because only then the cursor stands where it means. */
    write: (data: string) => {
      if (!data.includes(START)) return screen.write(data);
      const marks = [...data.matchAll(MARK)];
      // The history of a shell comes in one piece. Of its commands only the last one counts.
      const last = marks.findLastIndex(([, kind]) => kind === "C");
      const wanted = marks.slice(
        Math.max(
          0,
          marks.findLastIndex(([, kind], at) => at < last && kind === "A"),
        ),
      );
      let from = 0;
      for (const { 0: mark, 1: kind = "", index } of wanted) {
        screen.write(data.slice(from, index + mark.length));
        from = index + mark.length;
        note(kind);
      }
      screen.write(data.slice(from));
    },
    /** Null when the shell does not tell, or the command is gone. */
    last: (): Rows | null => {
      if (command === null) return null;
      const { from, to, text } = command;
      const end = screen.last();
      // Rows move up when old ones are dropped, and otherwise when the width changes.
      let now = Math.min(from, end);
      while (now >= 0 && screen.text(now) !== text) now -= 1;
      return now < 0 ? null : [now, to === null ? end : Math.min(end, to - from + now)];
    },
    reset: () => {
      prompt = null;
      command = null;
    },
  };
}
