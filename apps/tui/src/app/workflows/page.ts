/** The runs of the workflows of each machine, those that need the person first. */
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { age, count } from "../format.ts";
import { createMachineList } from "../machine-list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { type Run, runIcon } from "./acts.ts";
import { workflowsOf } from "./known.ts";
import { exampleLines } from "./example.ts";
import { createRunPage } from "./run-page.ts";

export interface WorkflowsPage extends Page {
  readonly run: () => Run | null;
}

export function createWorkflowsPage(app: App): WorkflowsPage {
  const keyOf = ({ host, run }: Run) => `${host.environmentId}:${run.id}`;
  const rowOf = (each: Run): Item => {
    const { run } = each;
    return {
      kind: "row",
      key: keyOf(each),
      icon: runIcon(run),
      title: run.title || run.workflow,
      tone: run.needsYou ? "loud" : run.endedAt === null ? "normal" : "quiet",
      columns: [
        quiet(run.title === "" ? "" : run.workflow),
        quiet(age(run.updatedAt, app.clock.now())),
      ],
    };
  };
  const list = createMachineList(app, {
    id: "workflows",
    entries: (host) => {
      const now = workflowsOf(app, host.environmentId).get();
      const { loading, problem, unavailable, definitionProblem, workflows } = now;
      const missing = problem ?? unavailable ?? (loading ? "asking" : null);
      return {
        words:
          missing ??
          (definitionProblem === null
            ? null
            : `the file with the workflows has a mistake. ${definitionProblem}`),
        items: [
          ...now.runs.map((run) => rowOf({ host, run })),
          ...(workflows.length > 0
            ? [
                { kind: "heading" as const, text: "What starts them" },
                ...workflows.map(({ name, triggers }) => ({
                  kind: "row" as const,
                  key: `${host.environmentId}:workflow:${name}`,
                  icon: null,
                  title: name,
                  tone: "quiet" as const,
                  columns: [quiet(""), quiet(triggers.join(", ") || "only a person")],
                })),
              ]
            : []),
        ],
      };
    },
    enter: () => enter(),
  });
  const all = (): ReadonlyArray<Run> =>
    list.hosts().flatMap((host) =>
      workflowsOf(app, host.environmentId)
        .get()
        .runs.map((run) => ({ host, run })),
    );
  const run = () => all().find((each) => keyOf(each) === list.mark()) ?? null;
  /** They are switched on somewhere, and nobody has written one yet. */
  const isNew = () => {
    const states = list.hosts().map((host) => workflowsOf(app, host.environmentId).get());
    const isEmpty = states.every(({ runs, workflows }) => runs.length + workflows.length === 0);
    return (
      isEmpty &&
      states.some(
        ({ loading, problem, unavailable, definitionProblem }) =>
          !loading && problem === null && unavailable === null && definitionProblem === null,
      )
    );
  };
  const enter = () => {
    const now = run();
    if (now) app.push(createRunPage(app, now));
  };

  return {
    key: "workflows",
    run,
    title: () => ({ text: "Workflows", ...list.where() }),
    places: () => ["workflows", "read"],
    marked: () => [...(run() ? ["run"] : []), "workflows"],
    hints: (): ReadonlyArray<HintEntry> => {
      const now = run();
      return [
        "page.step",
        ...(now ? [{ id: "page.enter", label: "open" }] : []),
        ...(now && now.run.questions.length > 0 ? ["run.answer"] : []),
        "app.menu",
        "page.back",
      ];
    },
    status: () => {
      const runs = all();
      const older = list
        .hosts()
        .reduce((sum, host) => sum + workflowsOf(app, host.environmentId).get().unlisted, 0);
      const calls = runs.filter((each) => each.run.needsYou).length;
      return {
        left: [
          ...(calls > 0 ? [inked(`${calls} ${calls === 1 ? "needs" : "need"} you`, "needs")] : []),
          ...(older > 0
            ? [quiet(`${calls > 0 ? ", " : ""}${older} older ones too, in T3's apps`)]
            : []),
        ],
        right: runs.length > 0 ? [quiet(count(runs.length, "run"))] : [],
      };
    },
    body: (surface, view) => {
      if (!isNew()) return list.body(surface, view);
      exampleLines(list.where().where ?? "a machine", surface.width)
        .slice(0, surface.height)
        .forEach((line, y) => surface.line(y, line));
      surface.selectable({ x: 0, y: 0, width: surface.width, height: surface.height });
      return { above: 0, below: 0 };
    },
    moves: list.moves,
    foot: () => {
      const now = run()?.run;
      if (!now) return [];
      const steps = `   ${count(now.done, "step")} done${now.failed > 0 ? `, ${now.failed} failed` : ""}`;
      return [{ text: now.result ?? now.stage }, quiet(steps)];
    },
  };
}
