/** What the diff page says about itself: in its title, and in place of files when there are none. */
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { Desk } from "./desk.ts";

export function wordsForNothing({ files, source, repository, handle }: Desk): string {
  const { problem } = files().state();
  const { kind } = source();
  const git = repository.state();
  if (kind !== "turn" && !git.loading && !git.repository)
    return handle.get().running
      ? "This folder itself is no Git repository. What changed in it shows once the turn has ended."
      : "This folder has no Git repository. m has “Make it a repository”.";
  if (problem !== null) return problem;
  return kind === "working"
    ? "Nothing is uncommitted. o shows other changes. ^R reads again, for what another program changed just now."
    : "There are no changes here. o shows others.";
}

export function titleEnd({ files, source, repository, only }: Desk): ReadonlyArray<Span> {
  const list = files().list();
  const { branch, ahead, behind } = repository.state();
  const sum = (key: "additions" | "deletions") => list.reduce((all, file) => all + file[key], 0);
  const steps = `${ahead > 0 ? ` ↑${ahead}` : ""}${behind > 0 ? ` ↓${behind}` : ""}`;
  const name = only();
  return [
    ...(source().kind === "working" && branch !== null
      ? [quiet(`${branch}${steps}${list.length > 0 ? "   " : ""}`)]
      : []),
    ...(list.length > 0
      ? [
          quiet(`${name ? `${name}, ` : ""}${count(list.length, "file")} `),
          inked(`+${sum("additions")} `, "added"),
          inked(`−${sum("deletions")}`, "removed"),
        ]
      : []),
  ];
}
