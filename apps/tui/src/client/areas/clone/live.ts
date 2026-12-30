// oxlint-disable effecttsgo/crypto-random-uuid, effecttsgo/global-date -- the edge between atoms and the interface
import {
  getAddProjectInitialQuery,
  getCloneDestinationPath,
  getCloneDirectoryName,
  getCloneDirectoryPath,
  normalizePastedCloneUrl,
} from "@t3tools/client-runtime/operations/projects";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectCloneSnapshot, ProjectCloneStage } from "@t3tools/contracts/projectClone";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ask, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { CloneArea, CloneState } from "./types.ts";

const STEPS: Readonly<Record<ProjectCloneStage, string>> = {
  connecting: "Connecting",
  counting: "Counting objects",
  receiving: "Receiving objects",
  resolving: "Resolving deltas",
  checkout: "Checking out files",
};

const shown = (snapshot: ProjectCloneSnapshot): CloneState => ({
  state: snapshot.phase,
  step: STEPS[snapshot.stage],
  percent: snapshot.percent,
  output: snapshot.stalled === true ? "Git has said nothing for a while." : snapshot.detail,
  // Git separates its lines with more than spaces.
  problem: snapshot.error?.replaceAll(/\p{Cc}+/gu, " ").trim() ?? null,
  projectId: snapshot.projectId,
  path: snapshot.destinationPath,
});

export function createClones(services: Asker): CloneArea {
  const { atoms, registry } = services;
  const { sourceControl } = atoms;
  return {
    clone: (environmentId, { url, into, name }) => {
      const projectId = ProjectId.make(crypto.randomUUID());
      const remoteUrl = normalizePastedCloneUrl(url);
      const config = registry.get(atoms.server.configValueAtom(environmentId));
      const { ghqCloneLayout = false, addProjectBaseDirectory = "" } = config?.settings ?? {};
      const title = name?.trim() || getCloneDirectoryName(remoteUrl);
      const folder = into || name ? title : getCloneDirectoryPath(remoteUrl, ghqCloneLayout);
      const destinationPath = getCloneDestinationPath(
        into?.trim() ||
          (ghqCloneLayout ? null : config?.newProjectsRoot) ||
          getAddProjectInitialQuery(addProjectBaseDirectory),
        folder,
      );
      const state = createSignal<CloneState>({
        state: "running",
        step: STEPS.connecting,
        percent: null,
        output: null,
        problem: null,
        projectId: null,
        path: destinationPath,
      });
      const clonesAtom = sourceControl.projectClones({ environmentId, input: {} });
      const show = () => {
        const snapshot = Option.getOrElse(
          AsyncResult.value(registry.get(clonesAtom)),
          () => [],
        ).find((candidate) => candidate.projectId === projectId);
        // T3 forgets a finished clone after a while; what was shown last stays.
        if (snapshot) state.set(keep(state.get(), shown(snapshot)));
      };
      const refuse = (problem: string) => state.set({ ...state.get(), state: "failed", problem });
      const stop = registry.subscribe(clonesAtom, () => queueMicrotask(show));
      const begin = async () => {
        if (remoteUrl === "" || folder === "") return refuse("Enter the address of a repository.");
        const started = await ask(
          services,
          sourceControl.startProjectClone,
          environmentId,
          {
            projectId,
            title,
            createdAt: new Date().toISOString(),
            remoteUrl,
            destinationPath,
          },
          "The repository could not be cloned.",
        );
        if (!started.ok) return refuse(started.message);
        state.set({ ...state.get(), projectId, path: started.value.cwd });
        show();
      };
      const applied = async (
        command: typeof sourceControl.cancelProjectClone | typeof sourceControl.retryProjectClone,
        no: string,
      ): Promise<Result> => {
        const answer = await ask(services, command, environmentId, { projectId }, no);
        if (!answer.ok) return answer;
        return answer.value.applied ? done : failure(no);
      };
      void begin();
      return {
        get: state.get,
        subscribe: state.subscribe,
        cancel: () => applied(sourceControl.cancelProjectClone, "The clone is over already."),
        retry: async () => {
          if (state.get().state === "running") return failure("It is still running.");
          if (state.get().projectId !== null)
            return applied(sourceControl.retryProjectClone, "This clone cannot be tried again.");
          state.set({ ...state.get(), state: "running", problem: null });
          await begin();
          const { problem } = state.get();
          return problem === null ? done : failure(problem);
        },
        close: stop,
      };
    },
    findRepositories: async (environmentId, name) => {
      if (!/^[^\s/]+(?:\/[^\s/]+)+$/u.test(name.trim()))
        return failure("Enter the whole name, such as owner/name.");
      const known = await ask(
        services,
        atoms.requests.discoverSourceControl,
        environmentId,
        {},
        "The accounts on that machine could not be read.",
      );
      if (!known.ok) return known;
      const forges = known.value.sourceControlProviders.filter(
        ({ status, auth }) => status === "available" && auth.status !== "unauthenticated",
      );
      if (forges.length === 0)
        return failure("That machine is signed in to no forge. An address can still be cloned.");
      const answers = await Promise.all(
        forges.map(({ kind }) =>
          ask(
            services,
            atoms.requests.lookupRepository,
            environmentId,
            { provider: kind, repository: name.trim() },
            "",
          ),
        ),
      );
      return {
        ok: true,
        repositories: answers.flatMap((answer) =>
          answer.ok
            ? [
                {
                  name: answer.value.nameWithOwner,
                  provider: answer.value.provider,
                  url: answer.value.url,
                },
              ]
            : [],
        ),
      };
    },
  };
}
