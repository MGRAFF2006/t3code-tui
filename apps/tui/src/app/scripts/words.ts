/** What a project script does, in words. */
import type { ScriptInput } from "../../client/areas/scripts/types.ts";
import { plainly } from "../../client/secrets.ts";
import { shorten } from "../../ui/text/cells.ts";

const SHOWN = 40;

export const roleOf = ({ onWorktree, onSettle }: ScriptInput): string =>
  onWorktree ? "in new worktrees" : onSettle ? "when settled" : "";

/** What it does without being asked, whole sentences. Empty when it only runs by hand. */
export const byItself = (script: ScriptInput): ReadonlyArray<string> => [
  ...(script.onWorktree
    ? [
        `It runs by itself in every new worktree${script.agentWaits ? ", and the agent waits for it" : ""}.`,
      ]
    : []),
  ...(script.onSettle ? ["It runs by itself each time a thread is settled."] : []),
  ...(script.opensPreview && script.previewUrl !== null
    ? [`T3 Code opens ${plainly(script.previewUrl)} when it starts.`]
    : []),
];

/** The first line of a command, with a mark when there is more. */
export function firstLine(command: string): string {
  const [first = "", ...more] = plainly(command).trim().split("\n");
  return shorten(more.length > 0 ? `${first} …` : first, SHOWN);
}
