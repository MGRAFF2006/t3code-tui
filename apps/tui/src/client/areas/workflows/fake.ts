import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { ThreadRef } from "../../types.ts";
import type { WorkflowAboutArea } from "./about.ts";
import type { WorkflowArea, WorkflowRun, WorkflowsState, WorkflowStep } from "./types.ts";

const MINUTE = 60_000;
const ok = { ok: true } as const;

const run = (id: string, now: number, rest: Partial<WorkflowRun>): WorkflowRun => ({
  id,
  workflow: "issue-to-pr",
  title: "",
  state: "running",
  stage: "",
  done: 0,
  failed: 0,
  result: null,
  questions: [],
  needsYou: false,
  parent: null,
  about: null,
  resumesAt: null,
  canResume: false,
  canCancel: true,
  startedAt: now - 20 * MINUTE,
  updatedAt: now - MINUTE,
  endedAt: null,
  ...rest,
});

/** One run asks, one is paused, one works and one is done. */
export function fakeWorkflows(
  simulation: Simulation,
  now: number,
  thread: (environmentId: EnvironmentId) => ThreadRef | null,
): WorkflowArea & WorkflowAboutArea {
  const machines = new Map<EnvironmentId, Source<WorkflowsState>>();
  const machine = (environmentId: EnvironmentId) => {
    const state =
      machines.get(environmentId) ??
      createSignal<WorkflowsState>({
        loading: false,
        problem: null,
        unavailable: null,
        workflows: [
          { name: "issue-to-pr", triggers: ["webhook issues"] },
          { name: "nightly-check", triggers: ["daily at 03:00"] },
        ],
        runs: [
          run("run-ask", now, {
            title: "Timer drifts after a pause",
            state: "waiting",
            stage: "Waits for you: Which way?",
            done: 3,
            needsYou: true,
            about: { title: "Timer drifts after a pause", url: "https://example.com/issues/12" },
            questions: [
              {
                name: "approach",
                title: "Which way?",
                body: "Both work. The first one touches **one file**, the second one all clocks.",
                links: [{ label: "The issue", url: "https://example.com/issues/12" }],
                choices: [
                  { value: "Small fix", explanation: "Only the timer", needsReason: false },
                  { value: "All clocks", explanation: "Three days of work", needsReason: false },
                  { value: "Stop", explanation: null, needsReason: true },
                ],
                askedAt: now - 4 * MINUTE,
                thread: thread(environmentId),
              },
            ],
          }),
          run("run-paused", now, {
            workflow: "nightly-check",
            title: "Check of 2026-12-29",
            state: "paused",
            stage: "Paused: the tests failed three times.",
            done: 5,
            failed: 1,
            needsYou: true,
            canResume: true,
          }),
          run("run-work", now, {
            title: "Export the results as CSV",
            stage: "Write the change",
            done: 2,
            about: { title: "Export the results as CSV", url: "https://example.com/issues/15" },
          }),
          run("run-done", now, {
            workflow: "nightly-check",
            title: "Check of 2026-12-28",
            state: "completed",
            stage: "Completed",
            done: 6,
            result: "All 214 tests passed.",
            canCancel: false,
            startedAt: now - 1_500 * MINUTE,
            updatedAt: now - 1_480 * MINUTE,
            endedAt: now - 1_480 * MINUTE,
          }),
        ],
        unlisted: 0,
        definitionProblem: null,
      });
    machines.set(environmentId, state);
    return state;
  };
  const steps = (environmentId: EnvironmentId, { done, failed, state }: WorkflowRun) =>
    ["Read the issue", "Plan", "Write the change", "Test", "Review", "Report"].flatMap(
      (name, index): ReadonlyArray<WorkflowStep> =>
        index > done || (index === done && state !== "running" && state !== "waiting")
          ? []
          : [
              {
                name,
                kind:
                  index === 2 ? "agent" : index === done && state === "waiting" ? "ask" : "step",
                state:
                  index === done
                    ? "running"
                    : failed > 0 && index === done - 1
                      ? "failed"
                      : "completed",
                attempts: failed > 0 && index === done - 1 ? 3 : 1,
                detail: null,
                thread: index === 2 ? thread(environmentId) : null,
                result: index === 0 ? "The timer starts again on every resume." : null,
                startedAt: now - (20 - index * 3) * MINUTE,
                endedAt: index === done ? null : now - (17 - index * 3) * MINUTE,
              },
            ],
    );
  return {
    // Issue 12 has the run that asks, 15 the one at work, and pull request 41 came out of the first.
    workflowRunsAbout: (item) => {
      const { environmentId } = "issue" in item ? item.issue : item.pullRequest;
      return simulation.act("workflows.about", environmentId, () => ({
        ok: true as const,
        runs: machine(environmentId)
          .get()
          .runs.filter(({ id, about }) =>
            "issue" in item
              ? about?.url?.endsWith(`/${item.issue.key}`) === true
              : id === "run-ask" && item.pullRequest.number === 41,
          )
          .map((one) => ({ ...one, environmentId })),
      }));
    },
    workflows: (environmentId) => {
      const state = machine(environmentId);
      const on = (action: string, id: string, change: (one: WorkflowRun) => Partial<WorkflowRun>) =>
        simulation.act(action, environmentId, () => {
          const one = state.get().runs.find((candidate) => candidate.id === id);
          if (!one) return fail("This run is not there any more.");
          if (one.endedAt !== null) return fail("This run is over.");
          state.set({
            ...state.get(),
            runs: state
              .get()
              .runs.map((other) =>
                other === one ? { ...one, updatedAt: now, ...change(one) } : other,
              ),
          });
          return ok;
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        answer: async (id, name, choice, reason) => {
          const question = state
            .get()
            .runs.find((one) => one.id === id)
            ?.questions.find((one) => one.name === name);
          if (!question) return fail("This question is answered already.");
          if (
            question.choices.find(({ value }) => value === choice)?.needsReason &&
            !reason?.trim()
          )
            return fail("This choice needs a reason.");
          return on("workflows.answer", id, ({ done }) => ({
            state: "running",
            stage: "Write the change",
            questions: [],
            needsYou: false,
            done: done + 1,
          }));
        },
        resume: (id) =>
          on("workflows.resume", id, () => ({
            state: "running",
            stage: "Test",
            needsYou: false,
            canResume: false,
          })),
        cancel: (id) =>
          on("workflows.cancel", id, () => ({
            state: "cancelled",
            stage: "Cancelled",
            questions: [],
            needsYou: false,
            canResume: false,
            canCancel: false,
            endedAt: now,
          })),
        close: () => {},
      };
    },
    workflowRun: (environmentId, runId) => {
      const state = machine(environmentId);
      const read = () => {
        const one = state.get().runs.find((candidate) => candidate.id === runId);
        return {
          loading: false,
          problem: one ? null : "This run is not there any more.",
          details: one
            ? {
                run: one,
                steps: steps(environmentId, one),
                result: one.result,
                touched: one.about ? [{ ...one.about, thread: null, state: "open" }] : [],
              }
            : null,
        };
      };
      const shown = createSignal(read());
      const stop = state.subscribe(() => shown.set(read()));
      return { get: shown.get, subscribe: shown.subscribe, close: stop };
    },
  };
}
