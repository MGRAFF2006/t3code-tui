/** What a new thread gets when nobody chooses, by the same rules as `start.ts`. */
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { T3ProjectFile } from "@t3tools/contracts/t3ProjectFile";
import * as Atom from "effect/reactivity/Atom";
import { ask, type Asker } from "./ask.ts";
import { createSignal, keep } from "./signal.ts";
import type { NewThreadDefaults, Signal } from "./types.ts";

export function watchNewThreadDefaults(
  services: Asker,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): Signal<NewThreadDefaults | null> & { readonly close: () => void } {
  const { atoms, registry } = services;
  const state = createSignal<NewThreadDefaults | null>(null);
  const configAtom = atoms.server.configValueAtom(environmentId);
  const projectAtom = atoms.projects.projectAtom({ environmentId, projectId });
  /** The project's `t3.json`. Only the workspace can come from it, never the access. */
  let file: T3ProjectFile | null = null;
  let read = false;

  const show = () => {
    const config = registry.get(configAtom);
    const project = registry.get(projectAtom);
    if (!config || !project) return state.set(null);
    const resolved = resolveProjectSettings(config.settings, projectId, project, file);
    if (!read && config.settings.defaultThreadEnvMode === null) {
      read = true;
      void ask(
        services,
        atoms.requests.readFile,
        environmentId,
        { cwd: project.workspaceRoot, relativePath: "t3.json" },
        "",
      ).then((answer) => {
        file = answer.ok ? parseT3ProjectFile(answer.value.contents) : null;
        show();
      });
    }
    const mode = resolveNewThreadEnvMode({
      projectSettings: resolved,
      workspaceRoot: project.workspaceRoot,
      newProjectsRoot: config.newProjectsRoot,
      projectHasThreads: registry
        .get(atoms.threadShells.navigationThreadShellsAtom)
        .some((thread) => thread.environmentId === environmentId && thread.projectId === projectId),
    });
    state.set(
      keep(state.get(), {
        runtimeMode: resolved.settings.defaultRuntimeMode,
        runtimeModeFrom: resolved.sources.defaultRuntimeMode === "project" ? "project" : "machine",
        workspace: mode === "worktree" ? "worktree" : "project",
      }),
    );
  };
  const stop = registry.subscribe(
    Atom.make((get) => [get(configAtom), get(projectAtom)] as const),
    () => queueMicrotask(show),
  );
  show();
  return { get: state.get, subscribe: state.subscribe, close: stop };
}
