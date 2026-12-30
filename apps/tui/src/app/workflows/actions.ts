import { browse } from "../browse.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import { mayNowhere, needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { answer, cancel, resume, type Run } from "./acts.ts";
import { createWorkflowsPage, type WorkflowsPage } from "./page.ts";
import { EXAMPLE, GUIDE, START } from "./example.ts";
import type { RunPage } from "./run-page.ts";

const listOf = (app: App): WorkflowsPage | null => {
  const page = app.page();
  return page.places().includes("workflows") ? (page as WorkflowsPage) : null;
};
const openOf = (app: App): RunPage | null => {
  const page = app.page();
  return page.places().includes("run") ? (page as RunPage) : null;
};
const runOf = (app: App): Run | null => openOf(app)?.run() ?? listOf(app)?.run() ?? null;
/** A question knows where it can be talked through. */
const threadOf = (app: App) =>
  openOf(app)?.thread() ?? runOf(app)?.run.questions.find(({ thread }) => thread)?.thread ?? null;
const urlOf = (app: App) => openOf(app)?.url() ?? runOf(app)?.run.about?.url ?? null;

const forRun = (
  id: string,
  name: string,
  when: (run: Run) => boolean,
  run: (app: App, run: Run) => void,
  more: Partial<Action> = {},
): Action => ({
  id: `run.${id}`,
  name,
  on: "run",
  where: ["workflows", "run"],
  ...more,
  when: (app) => {
    const now = runOf(app);
    return now !== null && when(now);
  },
  run: (app) => {
    const now = runOf(app);
    if (now) run(app, now);
  },
});

export const workflowActions: ReadonlyArray<Action> = needing(
  {
    // T3 loads the file when it is saved, which runs code on the machine.
    "workflow.remove": "terminal:operate",
    "run.answer": "orchestration:operate",
    "run.resume": "orchestration:operate",
    "run.cancel": "orchestration:operate",
  },
  [
    {
      id: "workflows.open",
      name: "Workflows",
      terms: ["automation", "runs", "pipeline"],
      when: (app) => listOf(app) === null || OPEN_ALREADY,
      run: (app) => app.push(createWorkflowsPage(app)),
    },
    ...(
      [
        ["example", "Copy an example of a workflow", (app: App) => app.copy(EXAMPLE, "Example")],
        ["start", "Copy the command that starts it", (app: App) => app.copy(START, "Command")],
        ["guide", "How workflows are written", (app: App) => browse(app, GUIDE)],
      ] as const
    ).map(([id, name, run]): Action => ({
      id: `workflows.${id}`,
      name,
      on: "workflows",
      where: ["workflows"],
      when: (app) => listOf(app) !== null,
      run,
    })),
    {
      id: "workflow.new",
      name: "New workflow",
      terms: ["definition", "file", "write"],
      on: "workflows",
      where: ["workflows"],
      when: (app) => listOf(app) !== null && (mayNowhere(app, "terminal:operate") ?? true),
      run: (app) => listOf(app)?.create(),
    },
    {
      id: "workflow.drop",
      name: "Drop my text",
      terms: ["discard", "unsaved"],
      where: ["workflows"],
      on: "definition",
      danger: true,
      when: (app) => listOf(app)?.hasUnsaved() === true,
      run: (app) => listOf(app)?.dropText(),
    },
    {
      id: "workflow.remove",
      name: "Delete this file",
      terms: ["definition", "remove"],
      keys: ["x"],
      where: ["workflows"],
      on: "definition",
      hint: "delete",
      help: "delete the marked file, cancel the marked run",
      danger: true,
      when: (app) => listOf(app)?.file() != null,
      run: (app) => listOf(app)?.remove(),
    },
    forRun(
      "answer",
      "Answer it",
      ({ run }) => run.questions.length > 0,
      (app, now) => {
        const [first, ...others] = now.run.questions;
        if (!first) return;
        if (others.length === 0) answer(app, now, first);
        else
          app.open({
            kind: "choose",
            title: "Which question?",
            answers: now.run.questions.slice(0, 9).map((question, index) => ({
              key: String(index + 1),
              label: question.title,
              run: () => answer(app, now, question),
            })),
          });
      },
      { keys: ["i"], hint: "answer", help: "answer its question" },
    ),
    forRun("resume", "Go on with it", ({ run }) => run.canResume, resume, {
      terms: ["resume", "continue"],
    }),
    {
      id: "run.thread",
      name: "Open its thread",
      on: "run",
      where: ["workflows", "run"],
      when: (app) => threadOf(app) !== null,
      run: (app) => {
        const ref = threadOf(app);
        if (ref) app.openThread(ref, { over: true });
      },
    },
    {
      id: "run.browse",
      name: "Open what it is about in the browser",
      keys: ["b"],
      hint: "browser",
      help: "what it is about, in the browser",
      on: "run",
      where: ["workflows", "run"],
      when: (app) => urlOf(app) !== null,
      run: (app) => browse(app, urlOf(app)),
    },
    forRun("cancel", "Cancel it", ({ run }) => run.canCancel, cancel, {
      terms: ["stop"],
      keys: ["x"],
      hint: "cancel",
      help: "cancel it",
    }),
  ],
  (app) => listOf(app)?.host()?.environmentId ?? runOf(app)?.host.environmentId,
);
