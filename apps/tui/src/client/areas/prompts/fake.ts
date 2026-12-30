import {
  buildNewThreadLink,
  type PromptLinkRepository,
  parseNewThreadLink,
  promptLinkAppPath,
} from "@t3tools/shared/promptLinks";
import type { Simulation } from "../../fake-simulate.ts";
import type { Project } from "../../types.ts";
import type { PromptArea } from "./types.ts";

const onGitHub = (url: string): PromptLinkRepository | null => {
  const path = /^https:\/\/github\.com\/([^/]+\/[^/]+)/u.exec(url)?.[1];
  return path ? { host: "github.com", path, url: `https://github.com/${path}` } : null;
};

export const fakePrompts = (
  simulation: Simulation,
  projects: () => ReadonlyArray<Project>,
): PromptArea => ({
  readPromptLink: (link, environmentId) =>
    simulation.act("readPromptLink", environmentId, () => {
      const path = promptLinkAppPath(link);
      const parsed = parseNewThreadLink(path?.split("?")[1] ?? "", {
        repository: onGitHub,
        pullRequest: () => null,
      });
      if (path === null || !parsed.ok || parsed.value.kind !== "new")
        return { ok: false, message: "This is no prompt link of T3 Code." };
      const { prompt, repository } = parsed.value;
      const project = projects().find(({ title }) => title === repository?.path.split("/")[1]);
      return {
        ok: true,
        link: {
          text: prompt.text,
          hidden: prompt.hiddenCharacters,
          thread: null,
          repository: repository && { name: repository.path, url: repository.url },
          project: project ? { environmentId: project.environmentId, id: project.id } : null,
          pullRequest: null,
          model: null,
          note: null,
        },
      };
    }),
  promptLink: (text, about) =>
    simulation.act("promptLink", about?.environmentId ?? null, () => {
      const title = projects().find(({ id }) => id === about?.projectId)?.title;
      return {
        ok: true,
        hasRepository: title !== undefined,
        link: buildNewThreadLink({
          prompt: text,
          repository: title ? onGitHub(`https://github.com/humunkulud/${title}`) : null,
        }),
      };
    }),
});
