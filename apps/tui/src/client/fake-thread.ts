/** Builds a server projection step by step, so the fake goes through T3's real feed and folds. */
import { type ChatAttachment, ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import type { Attachment } from "./types.ts";
import {
  MessageId,
  NodeId,
  PlanId,
  type ProjectId,
  ProviderSessionId,
  RunId,
  RuntimeRequestId,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import type { TaskList, TurnChanges } from "./entries.ts";
import type { Task } from "./types.ts";

type Projection = OrchestrationV2ThreadProjection;
type Run = Projection["runs"][number];
type ItemOf<T extends OrchestrationV2TurnItem["type"]> = Extract<
  OrchestrationV2TurnItem,
  { readonly type: T }
>;
type Shared =
  | "id"
  | "threadId"
  | "runId"
  | "nodeId"
  | "providerThreadId"
  | "providerTurnId"
  | "nativeItemRef"
  | "parentItemId"
  | "ordinal"
  | "status"
  | "title"
  | "startedAt"
  | "completedAt"
  | "updatedAt";
type Own<T extends OrchestrationV2TurnItem["type"]> = Omit<ItemOf<T>, Shared> &
  Partial<Pick<ItemOf<T>, "status" | "title">>;

const at = (ms: number) => DateTime.makeUnsafe(ms);

const chatAttachments = (
  attachments: ReadonlyArray<Attachment> = [],
): ReadonlyArray<ChatAttachment> =>
  attachments.map((file) => ({ ...file, id: ChatAttachmentId.make(file.id) }));

export class FakeThread {
  readonly id: ThreadId;
  projection: Projection;
  now: number;
  tasks: TaskList | null = null;
  private counter = 0;

  constructor(
    id: ThreadId,
    projectId: ProjectId,
    title: string,
    model: ModelSelection,
    startedAt: number,
  ) {
    this.id = id;
    this.now = startedAt;
    const time = at(startedAt);
    this.projection = {
      thread: {
        id,
        projectId,
        title,
        providerInstanceId: ProviderInstanceId.make(model.instanceId),
        modelSelection: model,
        runtimeMode: "approval-required",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        activeProviderThreadId: null,
        lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
        forkedFrom: null,
        createdBy: "user",
        creationSource: "web",
        createdAt: time,
        updatedAt: time,
        archivedAt: null,
        settledOverride: null,
        settledAt: null,
        lastVisitedAt: null,
        deletedAt: null,
      },
      runs: [],
      attempts: [],
      nodes: [],
      subagents: [],
      providerSessions: [],
      providerThreads: [],
      providerTurns: [],
      runtimeRequests: [],
      messages: [],
      plans: [],
      turnItems: [],
      checkpointScopes: [],
      checkpoints: [],
      contextHandoffs: [],
      contextTransfers: [],
      visibleTurnItems: [],
      updatedAt: time,
    };
  }

  get run(): Run | undefined {
    return this.projection.runs.findLast((run) => run.status === "running");
  }

  wait(seconds: number): this {
    this.now += seconds * 1000;
    return this;
  }

  configure(patch: Partial<Projection["thread"]>): this {
    this.projection = { ...this.projection, thread: { ...this.projection.thread, ...patch } };
    return this;
  }

  /** A message from the person that starts a run, or waits in the queue behind the current one. */
  ask(
    text: string,
    options: {
      readonly queued?: boolean;
      readonly messageId?: string;
      readonly attachments?: ReadonlyArray<Attachment>;
      readonly fresh?: boolean;
    } = {},
  ): this {
    const attachments = chatAttachments(options.attachments);
    const messageId = MessageId.make(options.messageId ?? this.next("message"));
    const runId = RunId.make(this.next("run"));
    const run: Run = {
      id: runId,
      threadId: this.id,
      ordinal: this.projection.runs.length + 1,
      providerInstanceId: this.projection.thread.providerInstanceId,
      modelSelection: this.projection.thread.modelSelection,
      providerThreadId: null,
      userMessageId: messageId,
      rootNodeId: null,
      activeAttemptId: null,
      status: options.queued ? "queued" : "running",
      ...(options.fresh ? { freshContext: true } : {}),
      ...(options.queued
        ? { queuePosition: this.projection.runs.filter((r) => r.status === "queued").length + 1 }
        : {}),
      requestedAt: at(this.now),
      startedAt: options.queued ? null : at(this.now),
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    };
    this.projection = {
      ...this.projection,
      runs: [...this.projection.runs, run],
      messages: [
        ...this.projection.messages,
        {
          id: messageId,
          threadId: this.id,
          runId,
          nodeId: null,
          role: "user",
          text,
          attachments,
          streaming: false,
          createdBy: "user",
          creationSource: "web",
          createdAt: at(this.now),
          updatedAt: at(this.now),
        },
      ],
    };
    if (!options.queued) this.userItem(messageId, text, runId, "turn_start", attachments);
    return this;
  }

  steer(text: string, messageId?: string, attachments?: ReadonlyArray<Attachment>): this {
    this.userItem(
      MessageId.make(messageId ?? this.next("message")),
      text,
      this.run?.id ?? null,
      "steer",
      chatAttachments(attachments),
    );
    return this;
  }

  say(text: string, options: { readonly streaming?: boolean } = {}): this {
    return this.item("assistant_message", {
      type: "assistant_message",
      messageId: MessageId.make(this.next("reply")),
      text,
      streaming: options.streaming ?? false,
      status: options.streaming ? "running" : "completed",
    });
  }

  think(text: string): this {
    return this.item("reasoning", { type: "reasoning", text, streaming: false });
  }

  command(input: string, output: string, exitCode = 0): this {
    return this.item("command_execution", {
      type: "command_execution",
      input,
      output,
      exitCode,
      status: exitCode === 0 ? "completed" : "failed",
    });
  }

  read(path: string): this {
    return this.item("dynamic_tool", {
      type: "dynamic_tool",
      toolName: "Read",
      title: "Read",
      input: { file_path: path },
      ...(/\.(?:png|jpe?g|webp)$/u.test(path) ? { viewedImagePath: path } : {}),
    });
  }

  edit(path: string, oldStr: string, newStr: string): this {
    return this.item("file_change", {
      type: "file_change",
      fileName: path,
      operation: "edit",
      oldStr,
      newStr,
      additions: newStr.split("\n").length,
      deletions: oldStr.split("\n").length,
    });
  }

  search(pattern: string, files: ReadonlyArray<string>): this {
    return this.item("file_search", {
      type: "file_search",
      pattern,
      results: files.map((fileName) => ({ fileName })),
    });
  }

  plan(markdown: string): this {
    return this.item("proposed_plan", {
      type: "proposed_plan",
      planId: PlanId.make(this.next("plan")),
      markdown,
      streaming: false,
    });
  }

  requestApproval(prompt: string, reason: string): this {
    const requestId = this.request("command");
    return this.item("approval_request", {
      type: "approval_request",
      requestId,
      requestKind: "command",
      prompt,
      reason,
      status: "waiting",
    });
  }

  /** `fields` asks for a user name and a token at once. */
  requestSecret(fields: boolean): this {
    return this.item("secret_request", {
      type: "secret_request",
      label: fields ? "Sign in to the registry" : "Password of the NAS",
      reason: fields
        ? "To push the image. A token comes from https://registry.example.org/tokens."
        : "To read its disk health over SSH.",
      delivery: "file",
      secretStatus: "pending",
      status: "waiting",
      ...(fields
        ? {
            fields: [
              { name: "user", label: "User name", secret: false },
              { name: "token", label: "Token", placeholder: "rt_…" },
              { name: "note", label: "Name of this machine", secret: false, optional: true },
            ],
          }
        : { placeholder: "admin@nas" }),
    });
  }

  requestFeedback(): this {
    const entries = [
      { turn: 1, type: "user" as const, length: 41 },
      {
        turn: 1,
        type: "tool" as const,
        tool: "preview_open",
        outcome: "error" as const,
        durationMs: 1_240,
      },
      { turn: 1, type: "assistant" as const, length: 63 },
    ];
    const texts = [
      "Open the display page and look at it.",
      null,
      "The preview does not open; I used curl instead.",
    ];
    const trace = { turns: 1, textTurns: 0, truncated: false, entries };
    return this.item("feedback_request", {
      type: "feedback_request",
      feedbackStatus: "pending",
      status: "waiting",
      preview: {
        kind: "bug",
        subject: "The preview tab does not open",
        expected: "A tab with the page",
        actual: "An error after a second",
        workaround: "curl",
        trace,
      },
      conversationTrace: {
        ...trace,
        textTurns: 1,
        entries: entries.map((entry, index) => ({
          ...entry,
          ...(texts[index] ? { text: texts[index] } : {}),
        })),
      },
    });
  }

  /** Never takes what was typed: the conversation only learns how it ended. */
  endRequest(id: string, status: "saved" | "declined" | "sent"): this {
    this.patchItems(
      (item) => item.id === id,
      (item) =>
        ({
          ...item,
          status: "completed",
          completedAt: at(this.now),
          ...(item.type === "secret_request"
            ? { secretStatus: status }
            : { feedbackStatus: status }),
        }) as OrchestrationV2TurnItem,
    );
    return this;
  }

  requestAnswer(questions: ReadonlyArray<OrchestrationV2UserInputQuestion>): this {
    const requestId = this.request("user_input");
    return this.item("user_input_request", {
      type: "user_input_request",
      requestId,
      questions,
      status: "waiting",
    });
  }

  /** T3's rule: a plan of the last turn in plan mode waits for a decision. */
  get planReady(): boolean {
    const last = this.projection.turnItems.findLast((item) => item.type === "user_message");
    return (
      this.projection.thread.interactionMode === "plan" &&
      this.projection.turnItems.some(
        (item) => item.type === "proposed_plan" && item.ordinal > (last?.ordinal ?? -1),
      )
    );
  }

  resolve(requestId: string, decision?: ProviderApprovalDecision): this {
    this.projection = {
      ...this.projection,
      runtimeRequests: this.projection.runtimeRequests.map((request) =>
        request.id === requestId
          ? {
              ...request,
              status: "resolved",
              resolvedAt: at(this.now),
              ...(decision ? { decision } : {}),
            }
          : request,
      ),
    };
    this.patchItems(
      (item) => "requestId" in item && item.requestId === requestId,
      (item) => ({ ...item, status: "completed", completedAt: at(this.now) }),
    );
    return this;
  }

  plansTasks(...tasks: ReadonlyArray<readonly [Task["status"], string]>): this {
    this.tasks = {
      runId: this.run?.id ?? null,
      tasks: tasks.map(([status, text], index) => ({ id: `task-${index}`, text, status })),
    };
    return this;
  }

  /** What each finished turn changed, from its file edits. */
  get changes(): ReadonlyArray<TurnChanges> {
    return this.projection.runs.flatMap((run) => {
      const edits = this.projection.turnItems.flatMap((item) =>
        item.type === "file_change" && item.runId === run.id ? [item] : [],
      );
      if (run.completedAt === null || edits.length === 0) return [];
      return [
        {
          runId: run.id,
          files: new Set(edits.map((item) => item.fileName)).size,
          additions: edits.reduce((sum, item) => sum + (item.additions ?? 0), 0),
          deletions: edits.reduce((sum, item) => sum + (item.deletions ?? 0), 0),
        },
      ];
    });
  }

  /** Ends the current run and starts the next queued message unless the person stopped it. */
  fail(message: string): this {
    this.item("error", {
      type: "error",
      status: "failed",
      failure: { class: "transport_error", message, code: null, retryable: true },
    } as never);
    return this.finish("failed");
  }

  finish(status: "completed" | "failed" | "interrupted" | "cancelled" = "completed"): this {
    const current = this.run;
    if (!current) return this;
    this.patchItems(
      (item) =>
        item.runId === current.id && (item.status === "running" || item.status === "waiting"),
      (item) =>
        ({
          ...item,
          status: status === "completed" ? "completed" : "interrupted",
          completedAt: at(this.now),
          ...("streaming" in item ? { streaming: false } : {}),
        }) as OrchestrationV2TurnItem,
    );
    this.projection = {
      ...this.projection,
      runs: this.projection.runs.map((run) =>
        run.id === current.id
          ? { ...run, status, completedAt: at(this.now) }
          : run.status === "queued" && status === "interrupted"
            ? { ...run, queueHeld: true }
            : run,
      ),
      runtimeRequests: this.projection.runtimeRequests.map((request) =>
        request.status === "pending" ? { ...request, status: "cancelled" } : request,
      ),
    };
    if (status === "completed") this.startNext();
    return this;
  }

  startNext(runId?: string): void {
    const queued = this.projection.runs.filter((run) => run.status === "queued");
    const next = runId ? queued.find((run) => run.id === runId) : queued[0];
    if (!next || this.run) return;
    this.projection = {
      ...this.projection,
      runs: this.projection.runs.map(({ queueHeld: _held, ...run }) =>
        run.id === next.id ? { ...run, status: "running", startedAt: at(this.now) } : run,
      ),
    };
    const message = this.projection.messages.find((entry) => entry.id === next.userMessageId);
    this.userItem(
      next.userMessageId,
      message?.text ?? "",
      next.id,
      "queued_turn",
      message?.attachments,
    );
  }

  editQueue(change: (runs: ReadonlyArray<Run>) => ReadonlyArray<Run>): void {
    const others = this.projection.runs.filter((run) => run.status !== "queued");
    const queued = change(this.projection.runs.filter((run) => run.status === "queued"));
    this.projection = {
      ...this.projection,
      runs: [...others, ...queued.map((run, index) => ({ ...run, queuePosition: index + 1 }))],
    };
  }

  setMessageText(messageId: string, text: string): void {
    this.projection = {
      ...this.projection,
      messages: this.projection.messages.map((message) =>
        message.id === messageId ? { ...message, text } : message,
      ),
    };
  }

  /** Adds text to the reply that streams now. */
  stream(text: string, done: boolean): void {
    const target = this.projection.turnItems.findLast(
      (item) => item.type === "assistant_message" && item.streaming,
    );
    if (!target) return;
    this.patchItems(
      (item) => item.id === target.id,
      (item) =>
        item.type === "assistant_message"
          ? {
              ...item,
              text: item.text + text,
              streaming: !done,
              status: done ? "completed" : "running",
              completedAt: done ? at(this.now) : null,
              updatedAt: at(this.now),
            }
          : item,
    );
  }

  private next(kind: string): string {
    this.counter += 1;
    return `${this.id}:${kind}:${this.counter}`;
  }

  private request(kind: "command" | "user_input") {
    const id = RuntimeRequestId.make(this.next("request"));
    this.projection = {
      ...this.projection,
      runtimeRequests: [
        ...this.projection.runtimeRequests,
        {
          id,
          nodeId: NodeId.make(this.next("node")),
          providerTurnId: null,
          nativeRequestRef: null,
          kind,
          status: "pending",
          responseCapability: {
            type: "live",
            providerSessionId: ProviderSessionId.make("session-fake"),
          },
          createdAt: at(this.now),
          resolvedAt: null,
        },
      ],
    };
    return id;
  }

  private userItem(
    messageId: MessageId,
    text: string,
    runId: RunId | null,
    inputIntent: ItemOf<"user_message">["inputIntent"],
    attachments: ReadonlyArray<ChatAttachment> = [],
  ) {
    this.item(
      "user_message",
      {
        type: "user_message",
        createdBy: "user",
        creationSource: "web",
        messageId,
        inputIntent,
        text,
        attachments,
      },
      runId,
    );
  }

  private item<T extends OrchestrationV2TurnItem["type"]>(
    _type: T,
    own: Own<T>,
    runId: RunId | null = this.run?.id ?? null,
  ): this {
    this.now += 2_000;
    const id = TurnItemId.make(this.next("item"));
    const ordinal = this.projection.turnItems.length;
    const open = own.status === "running" || own.status === "waiting";
    const item = {
      id,
      threadId: this.id,
      runId,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal,
      status: "completed",
      title: null,
      startedAt: at(this.now - 1_500),
      completedAt: open ? null : at(this.now),
      updatedAt: at(this.now),
      ...own,
    } as unknown as OrchestrationV2TurnItem;
    this.projection = {
      ...this.projection,
      turnItems: [...this.projection.turnItems, item],
      visibleTurnItems: [
        ...this.projection.visibleTurnItems,
        {
          position: ordinal,
          visibility: "local",
          sourceThreadId: this.id,
          sourceItemId: id,
          item,
        },
      ],
      updatedAt: at(this.now),
    };
    return this;
  }

  private patchItems(
    match: (item: OrchestrationV2TurnItem) => boolean,
    change: (item: OrchestrationV2TurnItem) => OrchestrationV2TurnItem,
  ): void {
    this.projection = {
      ...this.projection,
      turnItems: this.projection.turnItems.map((item) => (match(item) ? change(item) : item)),
      visibleTurnItems: this.projection.visibleTurnItems.map((row) =>
        match(row.item) ? { ...row, item: change(row.item) } : row,
      ),
    };
  }
}
