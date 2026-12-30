/** What a person does with a run: answers it, lets it go on, or stops it. */
import type { WorkflowQuestion, WorkflowRun } from "../../client/areas/workflows/types.ts";
import type { Host } from "../../client/types.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { refused } from "../rights.ts";
import type { App } from "../types.ts";
import { workflowsOf } from "./known.ts";

export interface Run {
  readonly host: Host;
  readonly run: WorkflowRun;
}

const SYMBOL: Readonly<Record<WorkflowRun["state"], Span | null>> = {
  running: icon("working"),
  waiting: icon("waiting"),
  paused: icon("limited"),
  completed: icon("done"),
  stopped: icon("failed"),
  skipped: null,
  cancelled: null,
};
export const runIcon = ({ questions, state }: WorkflowRun) =>
  questions.length > 0 ? icon("input") : SYMBOL[state];

const KEYS = 9;

export function answer(app: App, { host, run }: Run, question: WorkflowQuestion): void {
  if (refused(app, host.environmentId, "orchestration:operate")) return;
  const send = (choice: string, reason?: string) =>
    [
      () => workflowsOf(app, host.environmentId).answer(run.id, question.name, choice, reason),
      { say: `Answered: ${choice}.` },
    ] as const;
  const take = ({ value, needsReason }: WorkflowQuestion["choices"][number]) => {
    if (!needsReason) {
      void app.act(...send(value));
      return;
    }
    app.open({
      kind: "ask",
      title: `${value}: why?`,
      about: "The workflow wants a reason with this answer.",
      placeholder: "Reason",
      multiline: true,
      enter: "answer",
      run: (text) => {
        if (text.trim() === "") return "Write the reason.";
        return app.enter(...send(value, text.trim()));
      },
    });
  };
  const { choices, title } = question;
  if (choices.length <= KEYS)
    app.open({
      kind: "choose",
      title,
      answers: choices.map((choice, index) => ({
        key: String(index + 1),
        label: choice.value,
        ...(choice.explanation !== null && { note: choice.explanation }),
        run: () => take(choice),
      })),
    });
  else
    app.open({
      kind: "pick",
      title,
      placeholder: "Type to filter",
      rows: (query) =>
        choices
          .filter(({ value }) => value.toLowerCase().includes(query.trim().toLowerCase()))
          .map((choice) => ({
            key: choice.value,
            title: choice.value,
            note: choice.explanation ?? undefined,
            run: () => take(choice),
          })),
    });
}

export const resume = (app: App, { host, run }: Run) =>
  void app.act(() => workflowsOf(app, host.environmentId).resume(run.id), {
    say: `${run.title} goes on.`,
  });

export function cancel(app: App, { host, run }: Run): void {
  app.open({
    kind: "choose",
    title: `Cancel “${run.title}”?`,
    text: "Its agents are stopped and it cannot go on again. What they changed stays.",
    answers: [
      {
        key: "y",
        label: "Cancel it",
        run: () =>
          void app.act(() => workflowsOf(app, host.environmentId).cancel(run.id), {
            say: `${run.title} is cancelled.`,
          }),
      },
      { key: "n", label: "Let it work", run: () => {} },
    ],
  });
}
