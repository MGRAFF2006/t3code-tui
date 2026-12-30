/** Turns T3's shared feed into the plain entries that cross to the interface. Pure. */
import "./i18n.ts";
import {
  type ThreadFeedActivity,
  type ThreadFeedEntry,
  workEntryRowLabel,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { workEntryViewedImagePath } from "@t3tools/client-runtime/work-log/presentation";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { OrchestrationV2RuntimeRequest } from "@t3tools/contracts/orchestrationV2";
import type { ThreadHistoryRow } from "@t3tools/client-runtime/state/thread-history-merge";
import { feedbackRequestDisplay } from "@t3tools/client-runtime/feedback-request";
import { secretRequestDisplay } from "@t3tools/client-runtime/secret-request";
import type { Setup } from "./areas/setup/types.ts";
import { toldBy } from "./directives.ts";
import { callState, type GroupTime } from "./feed.ts";
import { keep } from "./signal.ts";
import type { Attachment, Entry, Task, ThreadRef, UnconfirmedState, WorkState } from "./types.ts";

/** An entry without its place and its revision, one per kind. */
type Body = Entry extends infer E ? (E extends Entry ? Omit<E, "revision"> : never) : never;
type Item = ThreadHistoryRow["item"];

export interface TurnChanges {
  readonly runId: RunId;
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
}

export interface TaskList {
  readonly runId: RunId | null;
  readonly tasks: ReadonlyArray<Task>;
}

export type Answered = Pick<OrchestrationV2RuntimeRequest, "status" | "decision">;

export interface EntrySource {
  readonly rows: ReadonlyArray<ThreadFeedEntry>;
  readonly groupTime: (groupId: string) => GroupTime | null;
  /** How approvals were answered, by request. */
  readonly answers: ReadonlyMap<string, Answered>;
  /** Turns that are not over. */
  readonly liveRuns: ReadonlySet<string>;
  readonly setup: { readonly runId: RunId | null; readonly setup: Setup } | null;
  readonly tasks: TaskList | null;
  readonly changes: ReadonlyArray<TurnChanges>;
  readonly queued: ReadonlyArray<{
    readonly id: RunId;
    readonly text: string;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly at: number;
  }>;
  readonly unconfirmed: ReadonlyArray<{
    readonly id: string;
    readonly text: string;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly state: UnconfirmedState;
    readonly problem: string | null;
    readonly createdAt: number;
  }>;
}

export interface Entries {
  /** Unchanged entries keep their identity between calls. */
  readonly build: (source: EntrySource) => ReadonlyArray<Entry>;
  /** What `Feed.toggle` calls the fold behind an entry. */
  readonly foldOf: (key: string) => string | null;
  readonly activityOf: (key: string) => ThreadFeedActivity | null;
}

const PREVIEW = 200;

const ACTIONS: Partial<
  Record<ThreadFeedActivity["icon"], Extract<Entry, { kind: "tool" }>["action"]>
> = {
  command: "command",
  edit: "edit",
  eye: "read",
  search: "search",
  globe: "web",
  browser: "browser",
};

/** What the app calls things this client does not draw. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "html-render": "a page the agent made",
  "home-widget": "a widget",
  "mcp-app": "an app",
  "viewed-images": "images",
  link_request: "a request to link another machine",
  handoff_request: "an offer to move this thread",
};

const firstLine = (text: string | null | undefined): string => {
  const line = text?.trim().split("\n", 1)[0]?.trim() ?? "";
  return line.length > PREVIEW ? `${line.slice(0, PREVIEW - 1)}…` : line;
};

const DECISIONS: Readonly<Record<NonNullable<Answered["decision"]>, string>> = {
  accept: "Approved",
  acceptForSession: "Approved for this session",
  acceptAlways: "Approved for good",
  decline: "Declined",
  cancel: "Declined and stopped",
};

/** "Approved: rm -rf dist". What was asked stands behind the answer. */
function approvalText(
  { prompt, title }: Extract<Item, { type: "approval_request" }>,
  answered: Answered | undefined,
): string {
  const word =
    answered?.decision !== undefined
      ? DECISIONS[answered.decision]
      : answered?.status === "expired" || answered?.status === "cancelled"
        ? "Not answered"
        : answered?.status === "resolved"
          ? "Answered"
          : "Approval requested";
  const what = firstLine(prompt ?? title);
  return what === "" || what === word ? word : `${word}: ${what}`;
}

const state = (activity: ThreadFeedActivity): WorkState => {
  const ended = callState(activity);
  if (ended === "declined") return ended;
  if (activity.status === "failure") return "failed";
  switch (ended) {
    case "inProgress":
      return "running";
    case "completed":
      return "done";
    default:
      return ended;
  }
};

export const attachmentsOf = (
  attachments: ReadonlyArray<ChatAttachment>,
): ReadonlyArray<Attachment> =>
  attachments.map(({ id, type, name, mimeType, sizeBytes }) => ({
    id,
    type: type === "image" ? "image" : "file",
    name,
    mimeType,
    sizeBytes,
  }));

/** The heading of a plan, else its first line. */
const planTitle = (markdown: string) =>
  firstLine(/^#+\s+(.+)$/mu.exec(markdown)?.[1] ?? markdown) || "Plan";

export function createEntries(
  environmentId: EnvironmentId,
  firstRevision: number,
  /** A text reads better now than when it was built. */
  changed: () => void = () => {},
): Entries {
  /** Messages that still stand there as they were written. */
  const raw = new WeakSet<ThreadFeedEntry>();
  let revision = firstRevision;
  let known = new Map<string, { readonly body: Body; readonly entry: Entry }>();
  let shown: ReadonlyArray<Entry> = [];
  let folds = new Map<string, string>();
  let activities = new Map<string, ThreadFeedActivity>();
  /** Rows and calls keep their identity upstream until they change, so each is turned into entries once. */
  const converted = new WeakMap<ThreadFeedEntry, ReadonlyArray<Body>>();
  /** What an entry was made from. Its details can change while its line stays the same. */
  const sources = new WeakMap<Body, Item>();
  const thread = (threadId: ThreadId): ThreadRef => ({ environmentId, threadId });

  const elsewhere = (
    base: Pick<Body, "key" | "at" | "runId">,
    what: string,
    label: string,
  ): Body => ({ ...base, kind: "elsewhere", what, label: ELSEWHERE[what] ?? (label || what) });

  /** The same with what it is about. */
  const named = (
    base: Pick<Body, "key" | "at">,
    { type, runId }: { readonly type: string; readonly runId: RunId | null },
    about: string,
  ): Body => ({
    ...base,
    runId,
    kind: "elsewhere",
    what: type,
    label: `${ELSEWHERE[type]}: ${about}`,
  });

  const subagentThread = (item: Extract<Item, { type: "subagent" }>): ThreadRef | null =>
    item.remoteChild
      ? { environmentId: item.remoteChild.environmentId, threadId: item.remoteChild.threadId }
      : item.childThreadId && thread(item.childThreadId);

  const activity = (
    entry: ThreadFeedActivity,
    grouped: boolean,
    { answers, liveRuns }: Pick<EntrySource, "answers" | "liveRuns">,
  ): Body => {
    const { item } = entry.projectedItem;
    const base = { key: entry.id, at: Date.parse(entry.createdAt), runId: entry.runId };
    const more = entry.canExpand;
    const time = {
      startedAt: (item.startedAt ?? item.updatedAt).epochMilliseconds,
      endedAt:
        entry.lifecycleStatus === "inProgress"
          ? null
          : (item.completedAt ?? item.updatedAt).epochMilliseconds,
    };
    // A single command stands for its group as "Ran git", which says less than the command.
    const label =
      (item.type === "command_execution" ? undefined : entry.groupStandIn?.label) ??
      workEntryRowLabel(entry.workEntry);
    const image = workEntryViewedImagePath(entry.workEntry);
    switch (item.type) {
      case "reasoning":
        return {
          ...base,
          kind: "thought",
          text: firstLine(item.text),
          live: item.streaming,
          grouped,
          ...time,
          more,
        };
      case "proposed_plan":
        return {
          ...base,
          kind: "plan",
          planId: item.planId,
          title: planTitle(item.markdown),
          // Some agents never say that a plan is finished; it is when their turn is.
          live: item.streaming && entry.runId !== null && liveRuns.has(entry.runId),
        };
      case "secret_request":
      case "feedback_request": {
        const display =
          item.type === "secret_request"
            ? secretRequestDisplay(item, entry.projectedItem.visibility)
            : feedbackRequestDisplay(item, entry.projectedItem.visibility);
        const what =
          item.type === "secret_request" ? item.label : `Feedback for T3: ${item.preview.subject}`;
        return {
          ...base,
          kind: "notice",
          text: `${what} · ${"label" in display ? display.label : "Waiting for you"}`,
          level: "info",
          thread: null,
          more: false,
        };
      }
      case "subagent":
        return {
          ...base,
          kind: "subagent",
          label: entry.summary,
          state: item.status === "failed" ? "failed" : state(entry),
          progress: firstLine(item.result ?? item.progress) || null,
          thread: subagentThread(item),
          ...time,
          more: more || item.prompt !== "",
        };
      case "error": {
        const hint = firstLine(entry.detail);
        return {
          ...base,
          kind: "error",
          text: entry.summary,
          hint: hint === "" || hint === entry.summary ? null : hint,
          retrying: item.retry !== undefined && item.status !== "failed",
          more: more || (entry.detail ?? "") !== hint,
        };
      }
      case "command_execution":
      case "file_change":
      case "file_search":
      case "web_search":
      case "dynamic_tool":
        return {
          ...base,
          kind: "tool",
          action: ACTIONS[entry.icon] ?? "other",
          label,
          state: state(entry),
          grouped,
          ...time,
          more,
          ...(image === null ? {} : { image }),
        };
      case "notification":
      case "system_notice":
      case "compaction":
      case "handoff":
      case "fork":
      case "thread_created":
      case "approval_request":
      case "user_input_request":
      case "run_interrupt_request":
      case "run_interrupt_result":
        return {
          ...base,
          kind: "notice",
          text:
            item.type === "approval_request"
              ? approvalText(item, answers.get(item.requestId))
              : label || entry.summary,
          level:
            item.type === "system_notice"
              ? (item.level ?? "warning")
              : entry.status === "failure"
                ? "error"
                : "info",
          thread:
            item.type === "thread_created"
              ? thread(item.targetThreadId)
              : item.type === "fork" && item.source.type === "run"
                ? thread(item.source.threadId)
                : null,
          more,
        };
      default:
        return elsewhere(base, item.type, entry.summary);
    }
  };

  const convert = (row: ThreadFeedEntry, source: EntrySource): ReadonlyArray<Body> => {
    const base = { key: row.id, at: Date.parse(row.createdAt) };
    switch (row.type) {
      case "message": {
        const { message } = row;
        const from =
          message.role === "assistant"
            ? "agent"
            : message.createdBy === undefined || message.createdBy === "user"
              ? "you"
              : "other";
        const told = from === "agent" ? toldBy(message.text, changed) : null;
        if (from === "agent" && told === null) raw.add(row);
        return [
          {
            ...base,
            kind: "message",
            id: message.id,
            runId: message.runId,
            from: from === "you" && message.scheduledTaskId ? "other" : from,
            text: told?.text ?? message.text,
            streaming: message.streaming,
            steered:
              message.inputIntent === "steer" || message.inputIntent === "promoted_queued_to_steer",
            attachments: attachmentsOf(message.attachments),
            thread: message.senderThreadId ? thread(message.senderThreadId) : null,
            ...(told !== null && told.templates.length > 0 && { templates: told.templates }),
          },
        ];
      }
      case "sent-message":
        return [
          {
            ...base,
            kind: "message",
            // It is a tool call upstream and has no message id; nothing can be done with it but read it.
            id: row.id as never,
            runId: row.runId,
            from: "agent",
            text: row.text,
            streaming: false,
            steered: false,
            attachments: [],
            thread: null,
          },
        ];
      case "run-fold":
        return [
          {
            ...base,
            kind: "fold",
            runId: row.runId,
            label: row.label,
            open: row.expanded,
            agents: row.agents ?? null,
          },
        ];
      case "work-toggle": {
        const time = source.groupTime(row.groupId);
        return [
          {
            ...base,
            kind: "work",
            runId: row.runId,
            label: row.summary,
            open: row.expanded,
            state: row.live ? "running" : row.hasFailure ? "failed" : "done",
            thought: row.thought ?? null,
            declined: time?.declined ?? 0,
            stopped: time?.stopped ?? 0,
            startedAt: time?.startedAt ?? base.at,
            endedAt: time?.endedAt ?? null,
          },
        ];
      }
      case "thinking":
        return [
          {
            ...base,
            kind: "busy",
            runId: row.runId,
            label: row.providerStartingLabel ?? row.label ?? "Thinking",
          },
        ];
      case "activity-group": {
        const grouped = row.id.startsWith("work-details:");
        const entries = row.activities.map((entry) => {
          const body = activity(entry, grouped, source);
          sources.set(body, entry.projectedItem.item);
          return body;
        });
        if (row.agentToggle)
          entries.push({
            key: `subagents:${row.agentToggle.groupId}`,
            at: base.at,
            runId: row.runId,
            kind: "subagents",
            label: row.agentToggle.summary,
            open: row.agentToggle.expanded,
          });
        return entries;
      }
      case "html-render":
        return [named(base, row, firstLine(row.render.title))];
      case "mcp-app":
        return [named(base, row, `${row.app.tool} of ${row.app.server}`)];
      default: {
        const other: { readonly type: string; readonly runId: RunId | null } = row;
        return [elsewhere({ ...base, runId: other.runId }, other.type, "")];
      }
    }
  };

  const same = (row: ThreadFeedEntry, source: EntrySource) => {
    let bodies = converted.get(row);
    if (bodies === undefined) {
      bodies = convert(row, source);
      // The answer to an approval and the end of a turn can come without a change of the row.
      const asks =
        row.type === "activity-group" &&
        row.activities.some(({ projectedItem }) =>
          ["approval_request", "proposed_plan"].includes(projectedItem.item.type),
        );
      if (!asks && !raw.delete(row)) converted.set(row, bodies);
    }
    return bodies;
  };

  return {
    foldOf: (key) => folds.get(key) ?? null,
    activityOf: (key) => activities.get(key) ?? null,
    build: (source) => {
      const next: typeof known = new Map();
      const nextFolds = new Map<string, string>();
      const nextActivities = new Map<string, ThreadFeedActivity>();
      const add = (body: Body) => {
        const before = known.get(body.key);
        if (before?.body === body) {
          next.set(body.key, before);
          return;
        }
        const was = before && sources.get(before.body);
        const entry =
          before && keep(was, sources.get(body)) === was
            ? keep(before.entry, { ...body, revision: before.entry.revision } as Entry)
            : undefined;
        if (entry !== undefined && entry === before?.entry) next.set(body.key, { body, entry });
        else {
          revision += 1;
          next.set(body.key, { body, entry: { ...body, revision } as Entry });
        }
      };

      // What a turn left behind stands after its last entry.
      const ends = new Map<RunId | null, Array<Body>>();
      const after = (runId: RunId | null, body: Body) =>
        ends.set(runId, [...(ends.get(runId) ?? []), body]);
      const runOf = (row: ThreadFeedEntry) =>
        row.type === "message" ? row.message.runId : row.runId;
      const lastRow = new Map<RunId | null, number>();
      source.rows.forEach((row, index) => lastRow.set(runOf(row), index));
      const endOf = (runId: RunId | null) =>
        source.rows[lastRow.get(runId) ?? source.rows.length - 1];
      if (source.setup !== null) {
        const { runId, setup } = source.setup;
        after(runId, { ...setup, kind: "setup", key: "setup", at: setup.startedAt, runId });
      }
      const list = source.tasks;
      if (list !== null)
        after(list.runId, {
          kind: "tasks",
          key: "tasks",
          at: Date.parse(endOf(list.runId)?.createdAt ?? "") || 0,
          runId: list.runId,
          tasks: list.tasks,
        });
      for (const change of source.changes)
        // A turn whose rows are not loaded keeps its changes for later.
        if (lastRow.has(change.runId))
          after(change.runId, {
            kind: "changes",
            key: `changes:${change.runId}`,
            at: Date.parse(endOf(change.runId)!.createdAt),
            ...change,
          });

      source.rows.forEach((row, index) => {
        for (const body of same(row, source)) add(body);
        if (row.type === "run-fold") nextFolds.set(row.id, row.id);
        if (row.type === "work-toggle") nextFolds.set(row.id, row.groupId);
        if (row.type === "activity-group") {
          for (const entry of row.activities) nextActivities.set(entry.id, entry);
          if (row.agentToggle)
            nextFolds.set(`subagents:${row.agentToggle.groupId}`, row.agentToggle.groupId);
        }
        const runId = runOf(row);
        if (lastRow.get(runId) !== index) return;
        for (const body of ends.get(runId) ?? []) add(body);
        ends.delete(runId);
      });
      for (const bodies of ends.values()) for (const body of bodies) add(body);
      for (const { id, text, attachments, at } of source.queued)
        add({ kind: "queued", key: id, at, runId: id, text, attachments });
      for (const {
        id,
        text,
        attachments,
        state: sending,
        problem,
        createdAt,
      } of source.unconfirmed)
        if (!next.has(id))
          add({
            kind: "unconfirmed",
            key: id,
            at: createdAt,
            runId: null,
            text,
            attachments,
            state: sending,
            problem,
          });

      known = next;
      folds = nextFolds;
      activities = nextActivities;
      const entries = Array.from(next.values(), ({ entry }) => entry);
      if (entries.length !== shown.length || entries.some((entry, index) => entry !== shown[index]))
        shown = entries;
      return shown;
    },
  };
}
