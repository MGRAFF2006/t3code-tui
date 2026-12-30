/** The last command of a shell that does not say where it begins, found by its prompt. Pure. */
import type { Rows } from "../../ui/emulator/commands.ts";

/** Everything up to the sign that prompts end with: `ada@pi:~/clock $`, `❯`, `#`. */
const PROMPT = /^.*?[$#%>❯➜λ»›](?=\s|$)/u;
const isEmpty = (row: string | undefined) => (row ?? "").trim() === "";

/** Without the empty rows before and behind the text. Null when there is none. */
export function withoutEmpty(rows: ReadonlyArray<string>, [from, to]: Rows): Rows | null {
  let [first, last] = [from, Math.min(to, rows.length - 1)];
  while (first <= last && isEmpty(rows[first])) first += 1;
  while (last >= first && isEmpty(rows[last])) last -= 1;
  return first > last ? null : [first, last];
}

/** `at`: the row of the cursor. Null while something still runs there, and before the first command. */
export function lastCommand(rows: ReadonlyArray<string>, at: number): Rows | null {
  const now = rows[at] ?? "";
  const [prompt] = PROMPT.exec(now) ?? [];
  if (prompt === undefined) return null;
  const from = rows
    .slice(0, at)
    .findLastIndex(
      (row) =>
        row.startsWith(prompt) && !isEmpty(row.slice(prompt.length)) && row.trim() !== now.trim(),
    );
  if (from < 0) return null;
  // Some prompts have a row above them, with the folder for example.
  const isTwoRows = !isEmpty(rows[at - 1]) && from > 0 && rows[from - 1] === rows[at - 1];
  let to = at - 1;
  // Enter on an empty prompt leaves one more of them.
  while (to > from && rows[to]!.trim() === now.trim()) to -= 1;
  return withoutEmpty(rows, [from, isTwoRows ? to - 1 : to]);
}
