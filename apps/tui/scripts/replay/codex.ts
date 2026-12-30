#!/usr/bin/env node
/**
 * Stands in for `codex app-server` on a test server, for what an ACP agent cannot show: goals, a message taken in the
 * middle of a turn, and levels of effort. It costs nothing and talks to nobody. README.md says how to add it.
 */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- a plain program outside of T3
import * as NodeReadline from "node:readline";

const VERSION = "0.190.0";
if (process.argv.includes("--version")) {
  process.stdout.write(`codex-cli ${VERSION}\n`);
  process.exit(0);
}

type Fields = Readonly<Record<string, unknown>>;
type GoalStatus = "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";
interface Goal {
  readonly threadId: string;
  readonly objective: string;
  readonly status: GoalStatus;
  readonly tokenBudget: number | null;
  readonly tokensUsed: number;
  readonly timeUsedSeconds: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}
interface Thread {
  readonly id: string;
  readonly cwd: string;
  goal: Goal | null;
  /** Turns that worked on the goal. */
  worked: number;
  turn: {
    readonly id: string;
    readonly stop: AbortController;
    readonly told: Array<string>;
  } | null;
}

/** A goal is met after so many turns. "blocked", "limit" and "budget" in it end the second turn that way. */
const GOAL_TURNS = 4;
const ENDS: ReadonlyArray<readonly [RegExp, GoalStatus]> = [
  [/\bblocked\b/iu, "blocked"],
  [/\blimit\b/iu, "usageLimited"],
  [/\bbudget\b/iu, "budgetLimited"],
];
const TOKENS = 18_400;
const STEP_MS = 1_500;
/** Real Codex begins the next turn of a goal at once. */
const NEXT_MS = 50;

const threads = new Map<string, Thread>();
const seconds = () => Math.floor(Date.now() / 1000);
const send = (message: object) => void process.stdout.write(`${JSON.stringify(message)}\n`);
const tell = (method: string, params: object) => send({ method, params });
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const turnOf = (id: string, status: string, startedAt: number) => ({
  id,
  items: [],
  itemsView: "notLoaded",
  status,
  error: null,
  startedAt,
  completedAt: status === "inProgress" ? null : seconds(),
  durationMs: null,
});

function threadAnswer(thread: Thread, params: Fields) {
  const now = seconds();
  const model = typeof params.model === "string" ? params.model : "replay-large";
  return {
    thread: {
      id: thread.id,
      sessionId: thread.id,
      preview: "",
      cwd: thread.cwd,
      createdAt: now,
      updatedAt: now,
      cliVersion: VERSION,
      ephemeral: false,
      modelProvider: "openai",
      projectId: null,
      source: "appServer",
      status: { type: "idle" },
      turns: [],
    },
    model,
    modelProvider: "openai",
    cwd: thread.cwd,
    approvalPolicy: "on-request",
    approvalsReviewer: "user",
    sandbox: { type: "workspaceWrite" },
  };
}

function changeGoal(thread: Thread, change: Partial<Goal>): Goal {
  const now = seconds();
  const { goal } = thread;
  if (goal === null) thread.worked = 0;
  thread.goal = {
    threadId: thread.id,
    objective: "",
    status: "active",
    tokenBudget: null,
    tokensUsed: 0,
    timeUsedSeconds: 0,
    createdAt: now,
    ...goal,
    ...change,
    updatedAt: now,
  };
  tell("thread/goal/updated", { threadId: thread.id, turnId: null, goal: thread.goal });
  return thread.goal;
}

async function play(thread: Thread, turnId: string, prompt: string, signal: AbortSignal) {
  const threadId = thread.id;
  const item = (phase: "started" | "completed", body: object) =>
    tell(`item/${phase}`, { threadId, turnId, [`${phase}AtMs`]: Date.now(), item: body });
  const say = (text: string) => {
    const id = crypto.randomUUID();
    item("started", { type: "agentMessage", id, text: "" });
    tell("item/agentMessage/delta", { threadId, turnId, itemId: id, delta: text });
    item("completed", { type: "agentMessage", id, text });
  };
  const run = async (command: string, output: string) => {
    const body = {
      type: "commandExecution",
      id: crypto.randomUUID(),
      command,
      cwd: thread.cwd,
      processId: null,
      source: "agent",
      commandActions: [],
    };
    const open = { aggregatedOutput: null, exitCode: null, durationMs: null };
    item("started", { ...body, ...open, status: "inProgress" });
    await pause(STEP_MS, signal);
    const ended = { aggregatedOutput: output, exitCode: signal.aborted ? 130 : 0 };
    const status = signal.aborted ? "failed" : "completed";
    item("completed", { ...body, ...ended, durationMs: STEP_MS, status });
  };
  const steps = Number(/\btake (\d+)\b/iu.exec(prompt)?.[1] ?? 2);
  say(steps > 2 ? "This takes a while." : "I look at it.");
  for (let step = 0; step < steps && !signal.aborted; step += 1) {
    await run(`npm test -- --part ${step + 1}`, "12 passed");
    const told = thread.turn?.told.splice(0) ?? [];
    if (told.length > 0 && !signal.aborted) say(`Read while I work: ${told.join(" / ")}`);
  }
  if (!signal.aborted) say("Done with this turn.");
}

function begin(thread: Thread, prompt: string) {
  const id = crypto.randomUUID();
  const stop = new AbortController();
  const at = seconds();
  thread.turn = { id, stop, told: [] };
  const running = async () => {
    tell("turn/started", { threadId: thread.id, turn: turnOf(id, "inProgress", at) });
    await play(thread, id, prompt, stop.signal);
    thread.turn = null;
    const { goal } = thread;
    if (goal?.status === "active" && !stop.signal.aborted) {
      thread.worked += 1;
      const early = ENDS.find(([word]) => word.test(goal.objective))?.[1];
      const isOver = thread.worked >= (early ? 2 : GOAL_TURNS);
      changeGoal(thread, {
        status: isOver ? (early ?? "complete") : "active",
        tokensUsed: goal.tokensUsed + TOKENS,
        timeUsedSeconds: goal.timeUsedSeconds + seconds() - at,
        ...(early === "budgetLimited" && { tokenBudget: 2 * TOKENS }),
      });
    }
    const status = stop.signal.aborted ? "interrupted" : "completed";
    tell("turn/completed", { threadId: thread.id, turn: turnOf(id, status, at) });
    setTimeout(() => {
      if (thread.goal?.status === "active" && thread.turn === null) begin(thread, "");
    }, NEXT_MS);
  };
  setTimeout(() => void running(), 0);
  return turnOf(id, "inProgress", at);
}

const EFFORTS = [
  { reasoningEffort: "low", description: "Quick" },
  { reasoningEffort: "medium", description: "Balanced" },
  { reasoningEffort: "high", description: "Thorough" },
];
const model = (id: string, displayName: string, isDefault: boolean) => ({
  id,
  model: id,
  displayName,
  description: displayName,
  hidden: false,
  isDefault,
  defaultReasoningEffort: "medium",
  supportedReasoningEfforts: EFFORTS,
});

const refuse = (code: number, message: string) => Object.assign(new Error(message), { code });
const words = (input: unknown) =>
  (input as ReadonlyArray<{ readonly type: string; readonly text?: string }>)
    .flatMap(({ text }) => text ?? [])
    .join("\n");

function answer(method: string, params: Fields): object {
  const threadId = String(params.threadId);
  const known = () => {
    const thread = threads.get(threadId);
    if (!thread) throw refuse(-32600, `thread not found: ${threadId}`);
    return thread;
  };
  switch (method) {
    case "initialize":
      return {
        userAgent: `codex_replay/${VERSION} (Linux; x86_64)`,
        codexHome: process.env.CODEX_HOME ?? process.cwd(),
        platformFamily: "unix",
        platformOs: "linux",
      };
    case "account/read":
      return { account: { type: "apiKey" }, requiresOpenaiAuth: false };
    case "model/list":
      return {
        data: [
          model("replay-large", "Replay large", true),
          model("replay-small", "Replay small", false),
        ],
        nextCursor: null,
      };
    case "config/read":
      return { config: {}, origins: {} };
    case "configRequirements/read":
      return { requirements: null };
    case "thread/start":
    case "thread/resume": {
      const id = method === "thread/start" ? crypto.randomUUID() : threadId;
      const cwd = typeof params.cwd === "string" ? params.cwd : process.cwd();
      const thread = threads.get(id) ?? { id, cwd, goal: null, worked: 0, turn: null };
      threads.set(id, thread);
      return threadAnswer(thread, params);
    }
    case "thread/read":
      return threadAnswer(known(), params);
    case "thread/unsubscribe":
      return { status: "notLoaded" };
    case "turn/start": {
      const { effort, model: asked } = params;
      const thread = known();
      const turn = begin(thread, words(params.input));
      // Said, so that everybody can see what a choice of model and effort came to.
      thread.turn?.told.push(`${String(asked)} at effort ${String(effort)}`);
      return { turn };
    }
    case "turn/steer": {
      const { turn } = known();
      if (turn === null) throw refuse(-32600, "no active turn to steer");
      turn.told.push(words(params.input));
      return { turnId: turn.id };
    }
    case "turn/interrupt":
      known().turn?.stop.abort();
      return {};
    case "thread/goal/get":
      return { goal: threads.get(threadId)?.goal ?? null };
    case "thread/goal/set": {
      const thread = known();
      const { objective, status } = params;
      if (thread.goal === null && typeof objective !== "string")
        throw refuse(-32600, "no goal exists");
      const goal = changeGoal(thread, {
        ...(typeof objective === "string" && { objective }),
        ...(typeof status === "string" && { status: status as GoalStatus }),
      });
      if (goal.status === "active" && thread.turn === null) begin(thread, "");
      return { goal };
    }
    case "thread/goal/clear": {
      const thread = known();
      const cleared = thread.goal !== null;
      thread.goal = null;
      if (cleared) tell("thread/goal/cleared", { threadId });
      return { cleared };
    }
    case "skills/list":
      return {
        data: (params.cwds as ReadonlyArray<string>).map((cwd) => ({
          cwd,
          errors: [],
          skills: [
            {
              name: "backup-check",
              description: "Compares the snapshots here with those of the backup",
              path: `${cwd}/.codex/skills/backup-check/SKILL.md`,
              scope: "repo",
              enabled: true,
            },
          ],
        })),
      };
    case "thread/list":
    case "mcpServerStatus/list":
    case "thread/backgroundTerminals/list":
      return { data: [], nextCursor: null };
    case "thread/name/set":
    case "thread/settings/update":
    case "thread/inject_items":
    case "thread/archive":
    case "config/mcpServer/reload":
      return {};
    default:
      throw refuse(-32601, `Method not found: ${method}`);
  }
}

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  const { id, method, params } = JSON.parse(line) as {
    readonly id?: string | number;
    readonly method?: string;
    readonly params?: Fields | null;
  };
  if (method === undefined || id === undefined) return;
  try {
    send({ id, result: answer(method, params ?? {}) });
  } catch (error) {
    const { code = -32603, message } = error as Error & { readonly code?: number };
    send({ id, error: { code, message } });
  }
});
