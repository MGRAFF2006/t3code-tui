/** The files that define a machine's workflows. The machine runs them, so saving one is running code there. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowDefinitionProblem } from "@t3tools/contracts/workflow";
import { ask, type Asker } from "../../ask.ts";
import { failure } from "../../errors.ts";
import type { Failure } from "../../types.ts";

export interface DefinitionProblem {
  readonly message: string;
  /** Of the file it stands with. null when T3 names no line. */
  readonly line: number | null;
}

export interface DefinitionFile {
  readonly name: string;
  /** As it is on the disk, with its own line ends. While it has problems, the last good version is what runs. */
  readonly source: string;
  /** What that last good version defines, each as `name@version`. */
  readonly workflows: ReadonlyArray<string>;
  readonly problems: ReadonlyArray<DefinitionProblem>;
}

export type DefinitionChange =
  | {
      readonly ok: true;
      /**
       * false: refused, and `problems` say why. true with `problems`: it is on the disk and does not run yet. true without:
       * it is what runs now.
       */
      readonly written: boolean;
      readonly problems: ReadonlyArray<DefinitionProblem>;
    }
  | Failure;

export interface WorkflowDefinitionArea {
  /** Asks the machine each time, never a cache: compare with it right before saving, somebody else may have written. */
  workflowDefinitions(environmentId: EnvironmentId): Promise<
    | {
        readonly ok: true;
        readonly folder: string;
        /** The machine was pointed at one file: none can be added beside it or removed. */
        readonly single: boolean;
        readonly files: ReadonlyArray<DefinitionFile>;
        /** Between files, such as one workflow in two of them. */
        readonly problems: ReadonlyArray<DefinitionProblem>;
      }
    | Failure
  >;
  /** A name that is not there yet makes the file. */
  saveWorkflowDefinition(
    environmentId: EnvironmentId,
    name: string,
    source: string,
  ): Promise<DefinitionChange>;
  removeWorkflowDefinition(environmentId: EnvironmentId, name: string): Promise<DefinitionChange>;
}

/** Between files a problem names its file, and then its line is one of that file. */
const problemOf = ({ message, file, line }: WorkflowDefinitionProblem): DefinitionProblem => ({
  message: file === undefined || message.includes(file) ? message : `${file}: ${message}`,
  line: line ?? null,
});
/** A file's own problems stand with it already. */
const ownProblemOf = ({ message, line }: WorkflowDefinitionProblem): DefinitionProblem => ({
  message,
  line: line ?? null,
});

export function createWorkflowDefinitions(services: Asker): WorkflowDefinitionArea {
  const { atoms, registry, hostLabel } = services;
  /** T3 answers all the same while workflows are off, but nothing of it would run. */
  const off = (environmentId: EnvironmentId): Failure | null =>
    registry.get(atoms.server.settingsValueAtom(environmentId))?.workflowsEnabled === false
      ? failure(`Workflows are off on ${hostLabel(environmentId)}. Turn them on in its settings.`)
      : null;
  return {
    workflowDefinitions: async (environmentId) => {
      const read = await ask(
        services,
        atoms.requests.workflowDefinitions,
        environmentId,
        {},
        "The files of the workflows could not be read.",
      );
      if (!read.ok) return off(environmentId) ?? read;
      const { directory, single, files, problems } = read.value;
      return (
        off(environmentId) ?? {
          ok: true,
          folder: directory,
          single,
          files: files.map((file) => ({
            name: file.name,
            source: file.source,
            workflows: file.workflows,
            problems: file.problems.map(ownProblemOf),
          })),
          problems: problems.map(problemOf),
        }
      );
    },
    saveWorkflowDefinition: async (environmentId, name, source) => {
      if (name.trim() === "") return failure("The file needs a name.");
      const saved = await ask(
        services,
        atoms.server.saveWorkflowDefinition,
        environmentId,
        { name: name.trim(), source },
        "The file could not be saved.",
      );
      return saved.ok
        ? {
            ok: true,
            written: saved.value.changed,
            problems: saved.value.problems.map((problem) =>
              problem.file === name.trim() ? ownProblemOf(problem) : problemOf(problem),
            ),
          }
        : saved;
    },
    removeWorkflowDefinition: async (environmentId, name) => {
      const removed = await ask(
        services,
        atoms.server.deleteWorkflowDefinition,
        environmentId,
        { name },
        "The file could not be removed.",
      );
      // T3 answers with the error of the disk, path and all.
      if (
        removed.ok &&
        !removed.value.changed &&
        removed.value.problems.some(({ message }) => /NotFound|ENOENT/u.test(message))
      )
        return failure("This file is not there any more.");
      return removed.ok
        ? {
            ok: true,
            written: removed.value.changed,
            problems: removed.value.problems.map(problemOf),
          }
        : removed;
    },
  };
}
