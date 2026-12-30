/** The runs of a machine's workflows, grouped and worded by T3's own rules. */
import {
  allWorkflowRunNodes,
  groupWorkflowRuns,
  listedWorkflowRuns,
  readWorkflowQuestion,
  workflowReferenceLabel,
  workflowReferenceThreadId,
  workflowResultLines,
  type WorkflowRunNode,
  workflowRunNow,
  workflowRunsAboutIssue,
  workflowRunsAboutPullRequest,
} from "@t3tools/client-runtime/workflows";
import {
  type EnvironmentId,
  ThreadId,
  EnvironmentId as Environments,
} from "@t3tools/contracts/baseSchemas";
import { IssueTrackerKind } from "@t3tools/contracts/issue";
import type {
  WorkflowQuestion as AskedQuestion,
  WorkflowRunDetail,
  WorkflowStep as StoredStep,
} from "@t3tools/contracts/workflow";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, askQuery, type Asker } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { ThreadRef } from "../../types.ts";
import type { WorkflowAboutArea } from "./about.ts";
import type {
  OpenWorkflowRun,
  WorkflowArea,
  WorkflowQuestion,
  WorkflowRun,
  WorkflowRunDetails,
  Workflows,
  WorkflowsState,
  WorkflowStep,
} from "./types.ts";

const needs = (node: WorkflowRunNode): boolean =>
  node.questions.length > 0 || node.run.status === "paused" || node.children.some(needs);
const flat = (nodes: ReadonlyArray<WorkflowRunNode>): ReadonlyArray<WorkflowRunNode> =>
  nodes.flatMap((node) => [node, ...flat(node.children)]);

/** A result as text: a sentence as it is, an object as one line for each of its fields. */
const text = (result: StoredStep["result"]): string | null => {
  const lines = workflowResultLines(result).map(({ label, value }) =>
    label === null ? value : `${label}: ${value}`,
  );
  return lines.length === 0 ? null : lines.join("\n");
};

export function createWorkflows(services: Asker): WorkflowArea & WorkflowAboutArea {
  const { atoms, registry, hostLabel } = services;

  const threadIn = (
    here: EnvironmentId,
    thread: { readonly threadId: string | null; readonly environmentId: string | null } | null,
  ): ThreadRef | null =>
    thread?.threadId == null
      ? null
      : {
          environmentId:
            thread.environmentId === null ? here : Environments.make(thread.environmentId),
          threadId: ThreadId.make(thread.threadId),
        };
  const questionOf = (here: EnvironmentId, question: AskedQuestion): WorkflowQuestion => {
    const { title, body, links, choices } = readWorkflowQuestion(question);
    return {
      name: question.name,
      title,
      body,
      links,
      choices: choices.map(({ value, description, requireReason }) => ({
        value,
        explanation: description,
        needsReason: requireReason,
      })),
      askedAt: Date.parse(question.askedAt),
      thread: threadIn(here, question.thread),
    };
  };
  const runOf = (here: EnvironmentId, node: WorkflowRunNode): WorkflowRun => {
    const { run } = node;
    return {
      id: run.runId,
      workflow: run.workflow,
      title: run.title,
      state: run.status,
      stage: workflowRunNow(node),
      done: run.progress?.done ?? 0,
      failed: run.progress?.failed ?? 0,
      result: text(run.result),
      questions: node.questions.map((question) => questionOf(here, question)),
      needsYou: needs(node),
      parent: run.parentRunId,
      about: run.subject
        ? { title: workflowReferenceLabel(run.subject), url: run.subject.url }
        : null,
      resumesAt: run.resumesAt === null ? null : Date.parse(run.resumesAt),
      canResume: run.status === "paused" && !run.retired,
      canCancel: run.endedAt === null,
      startedAt: Date.parse(run.startedAt),
      updatedAt: Date.parse(run.updatedAt),
      endedAt: run.endedAt === null ? null : Date.parse(run.endedAt),
    };
  };
  const stepOf = (here: EnvironmentId, step: StoredStep): WorkflowStep => ({
    name: step.name,
    kind: step.kind,
    state: step.status,
    attempts: step.attempts,
    detail: step.detail,
    thread: threadIn(here, step),
    result: text(step.result) ?? step.said,
    startedAt: Date.parse(step.startedAt),
    endedAt: step.endedAt === null ? null : Date.parse(step.endedAt),
  });
  const detailsOf = (here: EnvironmentId, detail: WorkflowRunDetail): WorkflowRunDetails => {
    const { run, steps, references, questions = [], children = [] } = detail;
    const node: WorkflowRunNode = {
      run,
      questions,
      children: children.map((child) => ({ run: child, questions: [], children: [] })),
    };
    return {
      run: runOf(here, node),
      steps: steps.map((step) => stepOf(here, step)),
      result: text(run.result),
      touched: references.map((reference) => {
        const threadId = workflowReferenceThreadId(reference);
        return {
          title: workflowReferenceLabel(reference),
          url: reference.url,
          thread: threadId === null ? null : threadIn(here, { threadId, environmentId: null }),
          state: reference.state,
        };
      }),
    };
  };

  /** Why there are none to show at all. */
  const unavailable = (
    get: { <A>(atom: Atom.Atom<A>): A },
    environmentId: EnvironmentId,
  ): string | null => {
    const settings = get(atoms.server.settingsValueAtom(environmentId));
    return settings === null || settings.workflowsEnabled
      ? null
      : `Workflows are off on ${hostLabel(environmentId)}. Turn them on in its settings.`;
  };

  return {
    workflowRunsAbout: async (item) => {
      const input =
        "issue" in item
          ? workflowRunsAboutIssue(
              { ...item.issue, tracker: IssueTrackerKind.make(item.issue.tracker) },
              { url: item.url, host: item.issue.host },
            )
          : workflowRunsAboutPullRequest(item.pullRequest, item.url);
      // Runs belong to the item and not to a project, so another machine may have worked on it.
      const machines = [...registry.get(atoms.catalog.catalogValueAtom).entries.keys()].filter(
        (id) =>
          registry.get(atoms.presentations.connectionPhaseAtom(id)) === "connected" &&
          registry.get(atoms.server.settingsValueAtom(id))?.workflowsEnabled === true,
      );
      const answers = await Promise.all(
        machines.map(async (environmentId) => ({
          environmentId,
          answer: await askQuery(
            services,
            atoms.server.workflowRunsAbout({ environmentId, input }),
            environmentId,
            "The workflow runs could not be read.",
          ),
        })),
      );
      const runs = answers.flatMap(({ environmentId, answer }) =>
        answer.ok
          ? allWorkflowRunNodes(
              groupWorkflowRuns([], answer.value.runs, answer.value.questions),
            ).map((node) => ({ ...runOf(environmentId, node), environmentId }))
          : [],
      );
      const failed = answers.find(({ answer }) => !answer.ok)?.answer;
      return runs.length === 0 && failed && !failed.ok
        ? failed
        : { ok: true, runs: runs.toSorted((left, right) => right.startedAt - left.startedAt) };
    },
    workflows: (environmentId): Workflows => {
      const liveAtom = atoms.server.workflowsLive({ environmentId, input: {} });
      const stateAtom = Atom.make((get): WorkflowsState => {
        const none = {
          problem: null,
          workflows: [],
          runs: [],
          unlisted: 0,
          definitionProblem: null,
        };
        const off = unavailable(get, environmentId);
        if (off !== null) return { ...none, loading: false, unavailable: off };
        const live = get(liveAtom);
        const snapshot = AsyncResult.getOrElse(live, () => null);
        if (snapshot === null)
          return {
            ...none,
            loading: !AsyncResult.isFailure(live),
            unavailable: null,
            problem: AsyncResult.isFailure(live)
              ? errorSentence(
                  Cause.squash(live.cause),
                  hostLabel(environmentId),
                  "The workflows could not be read.",
                )
              : null,
          };
        const groups = groupWorkflowRuns(
          snapshot.workflows,
          listedWorkflowRuns(snapshot.runs, false).runs,
          snapshot.questions,
        );
        const newest = (nodes: ReadonlyArray<WorkflowRunNode>) =>
          nodes.toSorted((left, right) => right.run.updatedAt.localeCompare(left.run.updatedAt));
        return {
          loading: false,
          problem: null,
          unavailable: null,
          workflows: snapshot.workflows.map(({ name, triggers }) => ({ name, triggers })),
          runs: flat([
            ...newest(groups.needsYou),
            ...newest(groups.workflows.flatMap(({ active }) => active)),
            ...newest(groups.workflows.flatMap(({ finished }) => finished)),
          ]).map((node) => runOf(environmentId, node)),
          unlisted: Math.max(snapshot.unlisted?.runs ?? 0, snapshot.unlisted?.questions ?? 0),
          definitionProblem: snapshot.definition?.problem ?? null,
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, { ...next, runs: keepRows(before.runs, next.runs, ({ id }) => id) }),
          );
        }),
      );
      return {
        get: state.get,
        subscribe: state.subscribe,
        answer: async (runId, name, choice, reason) => {
          const why = reason?.trim() ?? "";
          const question = state
            .get()
            .runs.find(({ id }) => id === runId)
            ?.questions.find((candidate) => candidate.name === name);
          if (question?.choices.find(({ value }) => value === choice)?.needsReason && why === "")
            return failure("This choice needs a reason.");
          return act(
            services,
            atoms.server.answerWorkflowQuestion,
            environmentId,
            { runId, name, choice, ...(why === "" ? {} : { reason: why }) },
            "The answer could not be sent.",
          );
        },
        resume: (runId) =>
          act(
            services,
            atoms.server.resumeWorkflowRun,
            environmentId,
            { runId },
            "The run could not go on.",
          ),
        cancel: (runId, reason) =>
          act(
            services,
            atoms.server.cancelWorkflowRun,
            environmentId,
            { runId, ...(reason?.trim() ? { reason: reason.trim() } : {}) },
            "The run could not be cancelled.",
          ),
        close: stop,
      };
    },
    workflowRun: (environmentId, runId): OpenWorkflowRun => {
      const queryAtom = atoms.server.workflowRun({ environmentId, input: { runId } });
      const stateAtom = Atom.make((get) => {
        const answer = get(queryAtom);
        const detail = AsyncResult.getOrElse(answer, () => null);
        return {
          loading: detail === null && !AsyncResult.isFailure(answer),
          problem:
            detail === null && AsyncResult.isFailure(answer)
              ? errorSentence(
                  Cause.squash(answer.cause),
                  hostLabel(environmentId),
                  "This run could not be read.",
                )
              : null,
          details: detail === null ? null : detailsOf(environmentId, detail),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      return { get: state.get, subscribe: state.subscribe, close: stop };
    },
  };
}
