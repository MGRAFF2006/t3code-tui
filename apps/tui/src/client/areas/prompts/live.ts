import {
  findPromptLinkProjects,
  findPromptLinkPullRequestThread,
  parseNewThreadLink,
  promptLinkRepositoryOf,
  resolvePromptLinkModelSelection,
} from "@t3tools/client-runtime/prompt-links";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import {
  buildNewThreadLink,
  parseThreadLinkPrompt,
  PROMPT_LINK_MAX_PROMPT_LENGTH,
  promptLinkAppPath,
  type PromptLinkRepository,
  promptLinkRepositoryName,
  sanitizeLinkedPrompt,
} from "@t3tools/shared/promptLinks";
import type { Asker } from "../../ask.ts";
import type { Failure } from "../../types.ts";
import type { PromptArea, PromptLink } from "./types.ts";

const failure = (message: string): Failure => ({ ok: false, message });
const NOTHING: PromptLink = {
  text: "",
  hidden: 0,
  thread: null,
  repository: null,
  project: null,
  pullRequest: null,
  model: null,
  note: null,
};

export function createPrompts({ atoms, registry }: Asker): PromptArea {
  const shells = () => registry.get(atoms.threadShells.navigationThreadShellsAtom);
  /** Those of a repository, the one somebody worked in last first. */
  const projectsWith = (repository: PromptLinkRepository) => {
    const used = new Map<string, string>();
    for (const { environmentId, projectId, updatedAt } of shells()) {
      const key = `${environmentId}:${projectId}`;
      if ((used.get(key) ?? "") < updatedAt) used.set(key, updatedAt);
    }
    const at = (project: { readonly environmentId: string; readonly id: string }) =>
      used.get(`${project.environmentId}:${project.id}`) ?? "";
    return findPromptLinkProjects(
      registry.get(atoms.projects.projectsAtom).toSorted((a, b) => at(b).localeCompare(at(a))),
      repository,
    );
  };
  const modelFor = (
    environmentId: EnvironmentId | null,
    provider: string | null,
    model: string | null,
  ): Pick<PromptLink, "model" | "note"> => {
    if (provider === null) return { model: null, note: null };
    const providers =
      environmentId === null
        ? []
        : (registry.get(atoms.server.providersValueAtom(environmentId)) ?? []);
    const found = resolvePromptLinkModelSelection(providers, { provider, model });
    if (found === null)
      return { model: null, note: `The link asks for ${provider}, which is not set up here.` };
    return {
      model: found.selection,
      note: found.exact
        ? null
        : `The link asks for ${model}, which ${provider} does not have here.`,
    };
  };

  return {
    readPromptLink: async (link, environmentId) => {
      const path = promptLinkAppPath(link.trim());
      if (path === null) return failure("This is no prompt link of T3 Code.");
      const url = new URL(path, "https://app.invalid");
      if (url.pathname !== "/new") {
        const [, machine, thread] = url.pathname.split("/").map(decodeURIComponent);
        const prompt = parseThreadLinkPrompt(url.search);
        if (!prompt.ok) return failure(prompt.error);
        return {
          ok: true,
          link: {
            ...NOTHING,
            text: prompt.value?.text ?? "",
            hidden: prompt.value?.hiddenCharacters ?? 0,
            thread: {
              environmentId: EnvironmentId.make(machine!),
              threadId: ThreadId.make(thread!),
            },
          },
        };
      }
      const parsed = parseNewThreadLink(url.search);
      if (!parsed.ok) return failure(parsed.error);
      const { value } = parsed;
      const repository = value.kind === "new" ? value.repository : value.pullRequest.repository;
      const project = repository === null ? undefined : projectsWith(repository)[0];
      const shared: PromptLink = {
        ...NOTHING,
        text: value.prompt?.text ?? "",
        hidden: value.prompt?.hiddenCharacters ?? 0,
        repository: repository && {
          name: promptLinkRepositoryName(repository),
          url: repository.url,
        },
        project: project ? { environmentId: project.environmentId, id: project.id } : null,
      };
      if (value.kind === "new")
        return {
          ok: true,
          link: {
            ...shared,
            ...modelFor(project?.environmentId ?? environmentId, value.provider, value.model),
          },
        };
      const { pullRequest } = value;
      const thread = findPromptLinkPullRequestThread(shells(), pullRequest);
      return {
        ok: true,
        link: {
          ...shared,
          thread: thread ? { environmentId: thread.environmentId, threadId: thread.id } : null,
          pullRequest: {
            number: pullRequest.number,
            ref: project
              ? {
                  environmentId: project.environmentId,
                  projectId: project.id,
                  host: pullRequest.repository.host,
                  repository: pullRequest.repository.path,
                  number: pullRequest.number,
                }
              : null,
          },
        },
      };
    },
    promptLink: async (text, about) => {
      // Pieces of the box become their names, as in a sent message.
      const prompt = replaceComposerContextReferences(text, ({ label }) => label).trim();
      if (sanitizeLinkedPrompt(prompt).text === "") return failure("There is no text for a link.");
      if (prompt.length > PROMPT_LINK_MAX_PROMPT_LENGTH)
        return failure(
          `A link holds ${PROMPT_LINK_MAX_PROMPT_LENGTH.toLocaleString("en-US")} characters at most, and this text has ${prompt.length.toLocaleString("en-US")}.`,
        );
      if (about === null)
        return { ok: true, link: buildNewThreadLink({ prompt }), hasRepository: false };
      const { environmentId, projectId, model } = about;
      const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
      const provider = registry
        .get(atoms.server.providersValueAtom(environmentId))
        ?.find(({ instanceId }) => instanceId === model?.instanceId);
      const repository = promptLinkRepositoryOf(project?.repositoryIdentity);
      return {
        ok: true,
        hasRepository: repository !== null,
        link: buildNewThreadLink({
          prompt,
          repository,
          provider: provider?.driver ?? null,
          model: provider ? (model?.model ?? null) : null,
        }),
      };
    },
  };
}
