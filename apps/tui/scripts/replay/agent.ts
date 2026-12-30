#!/usr/bin/env node
/**
 * An agent for test servers that plays `scenarios.ts` and costs nothing. It speaks ACP like the dev replay agent of
 * apps/server, and does what that one cannot: several questions at once, plans, commands, suggestions, errors, and calls
 * to T3's own tools. README.md says how to add it to a server.
 */
// oxlint-disable effecttsgo/global-fetch, effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- a plain program outside of T3
import * as NodeReadline from "node:readline";
import { COMMANDS, SCENARIOS, type Step } from "./scenarios.ts";

interface Message {
  readonly id?: string | number | null;
  readonly method?: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly result?: unknown;
}
interface McpServer {
  readonly url?: string;
  readonly headers?: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  readonly env?: ReadonlyArray<{ readonly name: string; readonly value: string }>;
}
/** T3 hands agents a small program that passes calls on. Its settings name the address behind it. */
function reached({ url, headers = [], env = [] }: McpServer) {
  const setting = (name: string) => env.find((each) => each.name === name)?.value;
  const address = url ?? setting("T3_ACP_MCP_ENDPOINT");
  const authorization = setting("T3_ACP_MCP_AUTHORIZATION");
  if (address === undefined) return null;
  return {
    address,
    headers: {
      ...Object.fromEntries(headers.map(({ name, value }) => [name, value])),
      ...(authorization !== undefined && { authorization }),
    },
  };
}
type Reached = NonNullable<ReturnType<typeof reached>>;
interface Session {
  model: string;
  turn: number;
  /** T3 had it before this process began. */
  readonly isOld: boolean;
  readonly servers: ReadonlyArray<McpServer>;
  stop: AbortController | null;
}

/** The name of the provider in the settings of the server, for agents that start others of their kind. */
const INSTANCE = process.argv[2] ?? "tuiReplay";
const LETTERS_MS = 30;
const STEP_MS = 250;
const RUN_MS = 700;

const sessions = new Map<string, Session>();
const waiting = new Map<string, (result: unknown) => void>();
let asked = 0;

const send = (message: object) =>
  void process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });

/** One call to a T3 tool over MCP. A tool that waits for the person takes as long as they do. */
async function callTool(server: Reached, name: string, input: object, signal: AbortSignal) {
  const base: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...server.headers,
  };
  let session: string | null = null;
  const post = async (body: object) => {
    const response = await fetch(server.address, {
      method: "POST",
      headers: session === null ? base : { ...base, "mcp-session-id": session },
      body: JSON.stringify({ jsonrpc: "2.0", ...body }),
      signal,
    });
    session ??= response.headers.get("mcp-session-id");
    return response.text();
  };
  await post({
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "tui-replay", version: "1" },
    },
  });
  await post({ method: "notifications/initialized" });
  const answer = await post({ id: 2, method: "tools/call", params: { name, arguments: input } });
  // Either plain JSON or one event with it.
  return answer.replace(/^[\s\S]*?data: /u, "").trim();
}

function player(sessionId: string, session: Session, signal: AbortSignal) {
  const update = (body: object) =>
    send({ method: "session/update", params: { sessionId, update: body } });
  const stream = async (sessionUpdate: string, text: string) => {
    for (const words of text.match(/(?:\S+\s*){1,3}/gu) ?? [text]) {
      if (signal.aborted) return;
      update({ sessionUpdate, content: { type: "text", text: words } });
      await pause(LETTERS_MS, signal);
    }
  };
  const finish = (toolCallId: string, status: string, text?: string) =>
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status,
      ...(text !== undefined && {
        content: [{ type: "content", content: { type: "text", text } }],
      }),
    });

  /** What T3 answers once the person did. null when the turn was stopped. */
  const ask = async (method: string, params: object): Promise<unknown> => {
    asked += 1;
    const id = `ask-${asked}`;
    const answer = new Promise<unknown>((resolve) => waiting.set(id, resolve));
    send({ id, method, params: { sessionId, ...params } });
    const stopped = new Promise<null>((resolve) =>
      signal.addEventListener("abort", () => resolve(null)),
    );
    const given = await Promise.race([answer, stopped]);
    waiting.delete(id);
    return given;
  };
  const allows = async (toolCallId: string, title: string, rawInput: object): Promise<boolean> => {
    const given = (await ask("session/request_permission", {
      toolCall: { toolCallId, kind: "execute", title, rawInput },
      options: [
        { optionId: "once", name: "Yes", kind: "allow_once" },
        { optionId: "always", name: "Yes, for this session", kind: "allow_always" },
        { optionId: "no", name: "No", kind: "reject_once" },
      ],
    })) as { readonly outcome?: { readonly optionId?: string } } | null;
    return given?.outcome?.optionId === "once" || given?.outcome?.optionId === "always";
  };

  const run = async (step: Extract<Step, { run: string }>) => {
    const toolCallId = crypto.randomUUID();
    const rawInput = { command: step.run };
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      kind: "execute",
      title: step.run,
      status: step.ask ? "pending" : "in_progress",
      rawInput,
    });
    if (step.ask && !(await allows(toolCallId, step.run, rawInput))) {
      finish(toolCallId, "failed");
      return;
    }
    if (step.ask) update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" });
    await pause(step.ms ?? RUN_MS, signal);
    finish(toolCallId, signal.aborted || step.fails ? "failed" : "completed", step.output ?? "");
  };

  const tool = async (name: string, input: object) => {
    const toolCallId = crypto.randomUUID();
    const own = JSON.parse(JSON.stringify(input).replaceAll("<instance>", INSTANCE)) as object;
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      kind: "other",
      title: name,
      status: "in_progress",
      rawInput: own,
    });
    const server = session.servers.map(reached).find((each) => each !== null);
    if (server === undefined) {
      finish(toolCallId, "failed", "This session was given no T3 tools.");
      return;
    }
    const answer = await callTool(server, name, own, signal).catch((error: unknown) =>
      String(error),
    );
    // What a secret tool gives back names a file, never the secret itself.
    finish(toolCallId, "completed", answer);
  };

  return async (steps: ReadonlyArray<Step>) => {
    for (let index = 0; index < steps.length && !signal.aborted; index += 1) {
      const step = steps[index]!;
      if ("say" in step) await stream("agent_message_chunk", step.say);
      else if ("think" in step) await stream("agent_thought_chunk", step.think);
      else if ("wait" in step) await pause(step.wait, signal);
      else if ("run" in step) {
        const together = [step];
        for (let next = steps[index + 1]; step.ask && next && "run" in next && next.ask;) {
          together.push(next);
          index += 1;
          next = steps[index + 1];
        }
        await Promise.all(together.map(run));
      } else if ("plan" in step)
        update({
          sessionUpdate: "plan_update",
          plan: { type: "markdown", planId: crypto.randomUUID(), content: step.plan },
        });
      else if ("tasks" in step)
        update({
          sessionUpdate: "plan",
          entries: step.tasks.map(([content, status]) => ({ content, status, priority: "medium" })),
        });
      else if ("form" in step) {
        const { form: properties, required, title } = step;
        const given = await ask("session/elicitation", {
          mode: "form",
          message: title,
          requestedSchema: { type: "object", properties, required },
        });
        // Said again, so that everybody can see what arrived here.
        if (given !== null) await stream("agent_message_chunk", `I got ${JSON.stringify(given)}. `);
      } else if ("tool" in step) await tool(step.tool, step.input);
      else if ("suggest" in step)
        update({
          sessionUpdate: "prompt_suggestions_update",
          suggestions: step.suggest.map((text) => ({ prompt: [{ type: "text", text }] })),
        });
      else throw new Error(step.error);
      await pause(STEP_MS, signal);
    }
  };
}

const models = (currentModelId: string) => ({
  currentModelId,
  availableModels: SCENARIOS.map(({ id, name }) => ({ modelId: id, name })),
});

async function answer(method: string, params: Readonly<Record<string, unknown>>): Promise<object> {
  const session = sessions.get(String(params.sessionId));
  switch (method) {
    case "initialize":
      return {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true, audio: false, embeddedContext: true },
          mcpCapabilities: { http: true },
        },
        authMethods: [],
        agentInfo: { name: "tui-replay", version: "1" },
      };
    case "session/new":
    case "session/load":
    case "session/resume": {
      const isNew = method === "session/new";
      const sessionId = isNew ? crypto.randomUUID() : String(params.sessionId);
      const model = SCENARIOS[0]!.id;
      sessions.set(sessionId, {
        model,
        turn: 0,
        isOld: !isNew,
        servers: (params.mcpServers as ReadonlyArray<McpServer> | undefined) ?? [],
        stop: null,
      });
      setTimeout(() => {
        send({
          method: "session/update",
          params: {
            sessionId,
            update: { sessionUpdate: "available_commands_update", availableCommands: COMMANDS },
          },
        });
      }, 0);
      return {
        ...(isNew && { sessionId }),
        models: models(model),
      };
    }
    case "session/set_model": {
      const model = String(params.modelId);
      if (!SCENARIOS.some(({ id }) => id === model)) throw new Error(`There is no ${model}.`);
      if (session && session.model !== model) {
        session.model = model;
        session.turn = 0;
      }
      return {};
    }
    case "session/prompt": {
      if (!session) throw new Error("This session is not known.");
      const { turns, once } = SCENARIOS.find(({ id }) => id === session.model)!;
      const text = JSON.stringify(params.prompt);
      // A process that was killed forgets its turns, but T3 only loads a session that has had one.
      const isOver =
        /Delegated tasks? finished/u.test(text) ||
        (once === true && (session.isOld || session.turn >= turns.length));
      const steps = isOver ? [{ say: "Noted." }] : turns[session.turn % turns.length]!;
      session.turn += 1;
      const stop = new AbortController();
      session.stop = stop;
      const play = player(String(params.sessionId), session, stop.signal);
      const command = /"text":"\/(\w+)/u.exec(text)?.[1];
      if (command === "compact")
        await play([{ wait: 800 }, { say: "The conversation is shorter now." }]);
      else await play(steps);
      return { stopReason: stop.signal.aborted ? "cancelled" : "end_turn" };
    }
    case "session/close":
      session?.stop?.abort();
      return {};
    case "authenticate":
    case "session/set_mode":
      return {};
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  const message = JSON.parse(line) as Message;
  const { id, method, params = {} } = message;
  if (method === undefined) {
    waiting.get(String(id))?.(message.result);
    return;
  }
  if (id === undefined || id === null) {
    if (method === "session/cancel") sessions.get(String(params.sessionId))?.stop?.abort();
    return;
  }
  answer(method, params).then(
    (result) => send({ id, result }),
    (error: Error & { readonly code?: number }) =>
      send({ id, error: { code: error.code ?? -32603, message: error.message } }),
  );
});
