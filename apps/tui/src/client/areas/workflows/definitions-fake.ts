import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { DefinitionFile, DefinitionProblem, WorkflowDefinitionArea } from "./definitions.ts";

const HELLO = `import { workflow } from "t3/workflows";

export const hello = workflow("hello", async ({ step }) => {
  const name = await step("ask", () => "Kanako");
  return \`Hello, \${name}!\`;
});
`;
const NIGHTLY = `import { workflow } from "t3/workflows";

export const nightly = workflow("nightly-check", async ({ step }) => {
  await step("test", () => run("pnpm test")
});
`;
const REFUSED: ReadonlyArray<DefinitionProblem> = [
  { message: "Unexpected token. A bracket is missing.", line: 3 },
];

export interface FakeDefinitions {
  readonly area: WorkflowDefinitionArea;
  /** Somebody else writes a file of the workflows, or removes it with null. */
  readonly changeWorkflowBehind: (
    environmentId: EnvironmentId,
    name: string,
    source: string | null,
  ) => void;
}

/** A file that runs and one that does not load. A source with the word BROKEN is refused. */
export function fakeWorkflowDefinitions(simulation: Simulation): FakeDefinitions {
  const machines = new Map<EnvironmentId, Map<string, DefinitionFile>>();
  const filesOf = (environmentId: EnvironmentId) => {
    const files =
      machines.get(environmentId) ??
      new Map<string, DefinitionFile>([
        ["hello.ts", { name: "hello.ts", source: HELLO, workflows: ["hello@1"], problems: [] }],
        [
          "nightly.ts",
          {
            name: "nightly.ts",
            source: NIGHTLY,
            workflows: ["nightly-check@3"],
            problems: [{ message: "Expected ')' but found '}'.", line: 5 }],
          },
        ],
      ]);
    machines.set(environmentId, files);
    return files;
  };
  const written = (name: string, source: string): DefinitionFile => ({
    name,
    source,
    workflows: Array.from(source.matchAll(/workflow\("([^"]+)"/gu), ([, id]) => `${id}@1`),
    problems: [],
  });
  return {
    changeWorkflowBehind: (environmentId, name, source) => {
      const files = filesOf(environmentId);
      if (source === null) files.delete(name);
      else files.set(name, written(name, source));
    },
    area: {
      workflowDefinitions: (environmentId) =>
        simulation.act("workflows.definitions", environmentId, () => ({
          ok: true as const,
          folder: "/home/mathis/.t3/workflows",
          single: false,
          files: [...filesOf(environmentId).values()],
          problems: [],
        })),
      saveWorkflowDefinition: (environmentId, name, source) =>
        simulation.act("workflows.saveDefinition", environmentId, () => {
          if (name.trim() === "") return fail("The file needs a name.");
          if (source.includes("BROKEN"))
            return { ok: true as const, written: false, problems: REFUSED };
          filesOf(environmentId).set(name.trim(), written(name.trim(), source));
          return { ok: true as const, written: true, problems: [] };
        }),
      removeWorkflowDefinition: (environmentId, name) =>
        simulation.act("workflows.removeDefinition", environmentId, () =>
          filesOf(environmentId).delete(name)
            ? { ok: true as const, written: true, problems: [] }
            : fail("This file is not there any more."),
        ),
    },
  };
}
