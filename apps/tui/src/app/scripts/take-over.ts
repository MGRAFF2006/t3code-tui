/** A script the repository offers. A stranger may have written it, so all of it is shown before it is taken over. */
import type { Script, ScriptInput, Scripts } from "../../client/areas/scripts/types.ts";
import { plainly } from "../../client/secrets.ts";
import { bold, inked, paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { App } from "../types.ts";
import { byItself } from "./words.ts";

/** Who has a part that only one script can have. */
const loses = (offered: ScriptInput, have: ReadonlyArray<Script>): ReadonlyArray<string> => [
  ...(offered.onWorktree
    ? have.filter(({ onWorktree }) => onWorktree).map(({ name }) => `${name} no longer does.`)
    : []),
  ...(offered.onSettle
    ? have
        .filter(({ onSettle }) => onSettle)
        .map(({ name }) => `${name} no longer runs when a thread is settled.`)
    : []),
];

export function openTakeOver(
  app: App,
  scripts: Scripts,
  offered: ScriptInput,
  done: () => void,
): void {
  const name = plainly(offered.name);
  const command = plainly(offered.command);
  const lines = command.split("\n");
  const itself = [...byItself(offered), ...loses(offered, scripts.get().scripts)].join(" ");
  app.open({
    kind: "text",
    title: `Take over “${name}” from t3.json?`,
    status: `${count(lines.length, "line")}, ${count(command.length, "character")}`,
    foot: () => "Nothing runs now.",
    keys: [
      {
        key: "y",
        label: "take it over",
        run: () => {
          app.closeSheets();
          void app
            .act(() => scripts.save(null, offered), {
              say: `${name} is a script of the project now. Nothing ran.`,
            })
            .then(done);
        },
      },
    ],
    lines: (width): ReadonlyArray<Line> => [
      ...paragraph("It comes with the repository. Read it before you take it over:", width, {
        style: QUIET,
      }),
      ...lines.flatMap((line) => paragraph([bold(line)], width)),
      ...(itself === "" ? [] : paragraph([inked(itself, "woke")], width)),
    ],
  });
}
