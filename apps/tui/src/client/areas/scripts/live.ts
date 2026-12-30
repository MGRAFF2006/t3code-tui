/** Reads and changes the scripts in the settings of a machine, or in those of one of its projects. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import { patchProjectOverrides } from "@t3tools/client-runtime/scoped-settings";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import type { ProjectScript } from "@t3tools/contracts/project";
import type { ServerSettings, ServerSettingsPatch } from "@t3tools/contracts/settings";
import { T3_PROJECT_FILE_NAME } from "@t3tools/contracts/t3ProjectFile";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";
import { resolveProjectScripts } from "@t3tools/shared/projectScripts";
import { clearProjectSettingsOverrides } from "@t3tools/shared/projectSettings";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { ask, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { freeId, moved, problemWith, saved, scriptOf, suggestions } from "./list.ts";
import type { ScriptArea, Scripts, ScriptsState } from "./types.ts";

const CATCH_UP_MS = 3_000;
const GONE = "This script is not there any more.";

export function createScripts(services: Asker): ScriptArea {
  const { atoms, registry, hostLabel } = services;
  return {
    suggestedScripts: async (environmentId, projectId) => {
      const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
      const settings = registry.get(atoms.server.configValueAtom(environmentId))?.settings;
      if (!project || !settings) return failure(`${hostLabel(environmentId)} is still loading.`);
      const read = await ask(
        services,
        atoms.requests.readFile,
        environmentId,
        { cwd: project.workspaceRoot, relativePath: T3_PROJECT_FILE_NAME, allowMissing: true },
        `${T3_PROJECT_FILE_NAME} could not be read.`,
      );
      if (!read.ok) return read;
      const { contents, exists, truncated } = read.value;
      if (exists === false) return { ok: true, scripts: [] };
      const file = truncated ? null : parseT3ProjectFile(contents);
      return file === null
        ? failure(`T3 does not understand the ${T3_PROJECT_FILE_NAME} of this project.`)
        : {
            ok: true,
            scripts: suggestions(file.scripts ?? [], resolveProjectScripts(settings, project)),
          };
    },
    scripts: (environmentId, projectId): Scripts => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);
      const projectAtom = projectId
        ? atoms.projects.projectAtom({ environmentId, projectId })
        : Atom.make(null);

      const listOf = (settings: ServerSettings): ReadonlyArray<ProjectScript> => {
        const project = registry.get(projectAtom);
        return project ? resolveProjectScripts(settings, project) : settings.defaultProjectScripts;
      };
      const read = (): ScriptsState => {
        const config = registry.get(configAtom);
        const project = registry.get(projectAtom);
        const none = { scripts: [], own: false, locked: null };
        // What this client may do comes a moment later than the rest.
        if (config === null || AsyncResult.isInitial(registry.get(sessionAtom)))
          return { ...none, loading: true, problem: null };
        if (projectId && project === null)
          return { ...none, loading: false, problem: "This project is not there any more." };
        const session = AsyncResult.getOrElse(registry.get(sessionAtom), () => null);
        const { settings, managedPolicy } = config;
        const scripts = listOf(settings);
        return {
          loading: false,
          problem: null,
          scripts: scripts.map(scriptOf),
          own: projectId !== undefined && scripts !== settings.defaultProjectScripts,
          // A script is a command for the machine, so T3 asks for more than the settings alone.
          locked:
            session !== null &&
            sessionGrantsScope(session, AuthSettingsWriteScope) &&
            sessionGrantsScope(session, AuthOrchestrationOperateScope)
              ? managedPolicy && isManagedSettingPath(managedPolicy, "defaultProjectScripts")
                ? `Managed by ${managedPolicy.organization}.`
                : null
              : "This client may only look at the scripts. Pair it again with more access.",
        };
      };
      const state = createSignal(read());
      const stop = registry.subscribe(
        Atom.make((get) => [get(configAtom), get(projectAtom), get(sessionAtom)] as const),
        () => queueMicrotask(() => state.set(keep(state.get(), read()))),
      );

      /** The settings T3 sends to everybody come after its answer, and those of an earlier change may still be on the way. */
      const caughtUp = (wanted: ReadonlyArray<ProjectScript>) =>
        new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(limit);
            stopWaiting();
            resolve();
          };
          const isThere = () => {
            const settings = registry.get(configAtom)?.settings;
            return settings !== undefined && Equal.equals(listOf(settings), wanted);
          };
          const limit = setTimeout(finish, CATCH_UP_MS);
          const stopWaiting = registry.subscribe(configAtom, () => {
            if (isThere()) queueMicrotask(finish);
          });
          if (isThere()) finish();
        });
      let last: Promise<unknown> = Promise.resolve();
      /** One after the other, because each change sends the whole list. */
      const change = (make: (settings: ServerSettings) => ServerSettingsPatch | string) => {
        const next = last.then(async (): Promise<Result> => {
          const { locked, problem, loading } = read();
          if (loading) return failure(`${hostLabel(environmentId)} is still loading.`);
          if (locked ?? problem) return failure((locked ?? problem)!);
          const patch = make(registry.get(configAtom)!.settings);
          if (typeof patch === "string") return failure(patch);
          const result = await ask(
            services,
            atoms.server.updateSettings,
            environmentId,
            { patch },
            "The scripts could not be saved.",
          );
          if (!result.ok) return result;
          await caughtUp(listOf(result.value));
          return done;
        });
        last = next.catch(() => {});
        return next;
      };
      const write = (
        make: (
          scripts: ReadonlyArray<ProjectScript>,
          settings: ServerSettings,
        ) => ReadonlyArray<ProjectScript> | null,
      ) =>
        change((settings) => {
          const scripts = make(listOf(settings), settings);
          if (scripts === null) return GONE;
          const patch = { defaultProjectScripts: scripts };
          return projectId
            ? {
                projectSettingsOverrides: {
                  [projectId]: patchProjectOverrides(settings, projectId, patch),
                },
              }
            : patch;
        });
      const taken = (settings: ServerSettings) =>
        new Set(
          [
            ...settings.defaultProjectScripts,
            ...Object.values(settings.projectSettingsOverrides).flatMap(
              (own) => own.defaultProjectScripts ?? [],
            ),
            ...registry
              .get(atoms.projects.environmentProjectsAtom(environmentId))
              .flatMap((project) => resolveProjectScripts(settings, project)),
          ].map(({ id }) => id),
        );

      return {
        get: state.get,
        subscribe: state.subscribe,
        save: async (id, input) => {
          const problem = problemWith(input);
          if (problem !== null) return failure(problem);
          return write((scripts, settings) =>
            saved(scripts, id ?? freeId(input.name, taken(settings)), id === null, input),
          );
        },
        // A shortcut T3's apps have for it stays in their settings and does nothing then.
        remove: (id) =>
          write((scripts) =>
            scripts.some((script) => script.id === id)
              ? scripts.filter((script) => script.id !== id)
              : null,
          ),
        move: (id, before) => write((scripts) => moved(scripts, id, before)),
        useMachines: async () =>
          projectId === undefined
            ? failure("This is the list of the machine already.")
            : change((settings) => ({
                projectSettingsOverrides: {
                  [projectId]: clearProjectSettingsOverrides(settings, projectId, [
                    "defaultProjectScripts",
                  ]),
                },
              })),
        close: stop,
      };
    },
  };
}
