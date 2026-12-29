/** Which skills and commands fit what is typed, ranked like in T3's mobile composer. */
import {
  dedupeProviderSkillsByName,
  dedupeSlashMenuItems,
  getProviderSkillsForSlashMenu,
  getProviderSlashCommandsForSlashMenu,
  isProviderSkillUserInvocable,
  providerSkillSearchText,
  resolveProviderSkillsForCwd,
  resolveProviderSlashCommandsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import type { ServerProvider, ServerProviderSkill } from "@t3tools/contracts/server";
import { foldSearchText } from "@t3tools/shared/path";
import { insertRankedSearchResult, scoreQueryMatch } from "@t3tools/shared/searchRanking";
import type { Suggestion } from "./types.ts";

const LIMIT = 20;
/** T3 answers these itself in its other clients. As text the agent would not know them. */
const OWN_COMMANDS: ReadonlySet<string> = new Set(["fork", "clear", "usage"]);

function skillScore(skill: ServerProviderSkill, query: string): number | null {
  const match = (value: string | undefined, base: number, step: number, fuzzyBase?: number) =>
    scoreQueryMatch({
      value: providerSkillSearchText(value),
      query,
      exactBase: base,
      prefixBase: base + step,
      boundaryBase: base + 2 * step,
      includesBase: base + 3 * step,
      ...(fuzzyBase === undefined ? {} : { fuzzyBase }),
      ...(base === 0 ? { boundaryMarkers: ["-", "_", "/"] } : {}),
    });
  const scores = [
    match(skill.name, 0, 2, 100),
    match(skill.displayName ?? skill.name, 1, 2, 110),
    match(skill.shortDescription, 20, 2),
    match(skill.description, 30, 2),
  ].filter((score): score is number => score !== null);
  return scores.length > 0 ? Math.min(...scores) : null;
}

function rankSkills(skills: ReadonlyArray<ServerProviderSkill>, typed: string) {
  const query = providerSkillSearchText(typed);
  if (!query) return skills.slice(0, LIMIT);
  const ranked: Array<{ item: ServerProviderSkill; score: number; tieBreaker: string }> = [];
  for (const skill of skills) {
    const score = skillScore(skill, query);
    if (score !== null)
      insertRankedSearchResult(ranked, { item: skill, score, tieBreaker: skill.name }, LIMIT);
  }
  return ranked.map(({ item }) => item);
}

const skillSuggestion = (skill: ServerProviderSkill): Suggestion => ({
  id: `skill:${skill.name}`,
  kind: "skill",
  label: `$${skill.name}`,
  description: skill.shortDescription ?? skill.description ?? "",
  insert: `$${skill.name} `,
});

export const suggestSkills = (provider: ServerProvider, cwd: string, query: string) =>
  rankSkills(
    dedupeProviderSkillsByName(
      resolveProviderSkillsForCwd(provider, cwd).filter(isProviderSkillUserInvocable),
    ),
    query,
  ).map(skillSuggestion);

/** Agents read their commands only at the start of a message; skills work everywhere. */
export function suggestCommands(
  provider: ServerProvider,
  cwd: string,
  query: string,
  atStart: boolean,
): ReadonlyArray<Suggestion> {
  const skills = getProviderSkillsForSlashMenu(resolveProviderSkillsForCwd(provider, cwd), true);
  const typed = foldSearchText(query);
  const commands = atStart
    ? getProviderSlashCommandsForSlashMenu(
        resolveProviderSlashCommandsForCwd(provider, cwd),
        skills,
        provider.driver,
      ).filter(
        (command) =>
          !OWN_COMMANDS.has(command.name.toLowerCase()) &&
          foldSearchText(command.name).includes(typed),
      )
    : [];
  return dedupeSlashMenuItems([
    ...commands.map((command) => ({ type: "provider-slash-command", command })),
    ...rankSkills(skills, query.replace(/^skill:?/iu, "")).map((skill) => ({
      type: "skill",
      skill,
    })),
  ]).map((item): Suggestion => {
    if ("skill" in item) return skillSuggestion(item.skill);
    const { name, description } = item.command;
    return {
      id: `command:${name}`,
      kind: "command",
      label: `/${name}`,
      description: description ?? "",
      insert: `/${name} `,
    };
  });
}
