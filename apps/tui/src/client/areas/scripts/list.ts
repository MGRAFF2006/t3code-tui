/** What a change makes of a list of scripts. T3 has these rules only in apps/web (`projectScripts.ts`). */
import { MAX_SCRIPT_ID_LENGTH } from "@t3tools/contracts/keybindings";
import type { ProjectScript } from "@t3tools/contracts/project";
import type { T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";
import type { Script, ScriptInput } from "./types.ts";

export const scriptOf = (script: ProjectScript): Script => ({
  id: script.id,
  name: script.name,
  command: script.command,
  icon: script.icon,
  onWorktree: script.runOnWorktreeCreate,
  agentWaits: script.runOnWorktreeCreate && script.async === false,
  onSettle: script.runOnSettle === true,
  stopOnSettle: script.stopOnSettle === true,
  previewUrl: script.previewUrl ?? null,
  opensPreview: script.autoOpenPreview === true,
});

/** The scripts of a `t3.json` the project does not have, by the rule of apps/web (`ProjectScriptsControl.tsx`). */
export const suggestions = (
  offered: ReadonlyArray<T3ProjectFileScript>,
  have: ReadonlyArray<ProjectScript>,
): ReadonlyArray<ScriptInput> =>
  offered
    .filter(
      ({ name, command }) =>
        !have.some(
          (script) =>
            script.command === command || script.name.toLowerCase() === name.toLowerCase(),
        ),
    )
    .map((script) => ({
      name: script.name,
      command: script.command,
      icon: script.icon ?? "play",
      onWorktree: script.runOnWorktreeCreate ?? false,
      agentWaits: script.runOnWorktreeCreate === true && script.async === false,
      onSettle: script.runOnSettle ?? false,
      stopOnSettle: script.stopOnSettle ?? false,
      previewUrl: script.previewUrl ?? null,
      opensPreview: script.previewUrl !== undefined && script.autoOpenPreview === true,
    }));

const stored = (id: string, input: ScriptInput): ProjectScript => {
  const previewUrl = input.previewUrl?.trim() || null;
  return {
    id,
    name: input.name.trim(),
    command: input.command.trim(),
    icon: input.icon,
    runOnWorktreeCreate: input.onWorktree,
    ...(input.onWorktree && input.agentWaits ? { async: false } : {}),
    ...(input.onSettle ? { runOnSettle: true } : {}),
    ...(input.stopOnSettle ? { stopOnSettle: true } : {}),
    ...(previewUrl === null ? {} : { previewUrl, autoOpenPreview: input.opensPreview }),
  };
};

/** Shortcuts of T3's apps name a script by its id, so a new one must be free on the whole machine. */
export function freeId(name: string, taken: ReadonlySet<string>): string {
  const word =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .slice(0, MAX_SCRIPT_ID_LENGTH)
      .replace(/^-+|-+$/gu, "") || "script";
  for (let count = 1; ; count += 1) {
    const end = count === 1 ? "" : `-${count}`;
    const id = `${word.slice(0, MAX_SCRIPT_ID_LENGTH - end.length)}${end}`;
    if (!taken.has(id)) return id;
  }
}

/** null when the script is not there any more. */
export function saved(
  scripts: ReadonlyArray<ProjectScript>,
  id: string,
  isNew: boolean,
  input: ScriptInput,
): ReadonlyArray<ProjectScript> | null {
  if (!isNew && !scripts.some((script) => script.id === id)) return null;
  const others = scripts.map((script): ProjectScript =>
    script.id === id
      ? stored(id, input)
      : {
          ...script,
          ...(input.onWorktree && script.runOnWorktreeCreate ? { runOnWorktreeCreate: false } : {}),
          ...(input.onSettle && script.runOnSettle ? { runOnSettle: false } : {}),
        },
  );
  return isNew ? [...others, stored(id, input)] : others;
}

export function moved(
  scripts: ReadonlyArray<ProjectScript>,
  id: string,
  before: string | null,
): ReadonlyArray<ProjectScript> | null {
  const script = scripts.find((candidate) => candidate.id === id);
  if (!script) return null;
  if (before === id) return scripts;
  const rest = scripts.filter((candidate) => candidate !== script);
  const at = before === null ? -1 : rest.findIndex((candidate) => candidate.id === before);
  return rest.toSpliced(at < 0 ? rest.length : at, 0, script);
}

export const problemWith = ({ name, command, previewUrl }: ScriptInput): string | null =>
  name.trim() === ""
    ? "A script needs a name."
    : command.trim() === ""
      ? "A script needs a command."
      : previewUrl?.trim() && !URL.canParse(previewUrl.trim())
        ? "The page needs a whole address, such as http://localhost:3000."
        : null;
