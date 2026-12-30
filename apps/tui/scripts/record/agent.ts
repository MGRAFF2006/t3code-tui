#!/usr/bin/env node
/**
 * The agent of the recording. It speaks ACP, plays `story.ts` and costs nothing. Unlike the one in ../replay it goes by
 * what was asked and not by a model, changes real files, and is slow enough to be read.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- a plain program outside of T3
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import { type Step, stepsFor } from "./story.ts";

interface Session {
  readonly folder: string;
  stop: AbortController | null;
}
const MODEL = { modelId: "demo", name: "Demo" };
const WORDS_MS = 55;
const STEP_MS = 280;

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

async function play(sessionId: string, folder: string, step: Step, signal: AbortSignal) {
  const update = (body: object) =>
    send({ method: "session/update", params: { sessionId, update: body } });
  const request = async (method: string, params: object) => {
    asked += 1;
    const id = `ask-${asked}`;
    const answer = new Promise<unknown>((resolve) => waiting.set(id, resolve));
    send({ id, method, params: { sessionId, ...params } });
    const stopped = new Promise<null>((resolve) =>
      signal.addEventListener("abort", () => resolve(null)),
    );
    return Promise.race([answer, stopped]);
  };
  const toolCallId = crypto.randomUUID();
  const call = (kind: string, title: string, rawInput: object, more: object = {}) =>
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      kind,
      title,
      status: "in_progress",
      rawInput,
      ...more,
    });
  const finish = (status: string, content: ReadonlyArray<object> = []) =>
    update({ sessionUpdate: "tool_call_update", toolCallId, status, content });

  if ("say" in step) {
    for (const words of step.say.match(/\S+\s*/gu) ?? []) {
      if (signal.aborted) return;
      update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words } });
      await pause(WORDS_MS, signal);
    }
  } else if ("wait" in step) await pause(step.wait, signal);
  else if ("read" in step) {
    const path = NodePath.join(folder, step.read);
    call("read", step.read, { path: step.read }, { locations: [{ path }] });
    await pause(STEP_MS, signal);
    finish("completed");
  } else if ("edit" in step) {
    const path = NodePath.join(folder, step.edit);
    const before = NodeFS.readFileSync(path, "utf8");
    const after = before.replace(step.from, () => step.to);
    call("edit", step.edit, { path: step.edit }, { locations: [{ path }] });
    await pause(STEP_MS, signal);
    NodeFS.writeFileSync(path, after);
    finish("completed", [{ type: "diff", path, oldText: before, newText: after }]);
  } else if ("question" in step)
    await request("elicitation/create", {
      mode: "form",
      message: step.question,
      requestedSchema: {
        type: "object",
        title: step.header,
        properties: {
          answer: {
            type: "string",
            title: step.header,
            description: step.question,
            enum: step.options,
          },
        },
        required: ["answer"],
      },
    });
  else {
    const rawInput = { command: step.run };
    call("execute", step.run, rawInput);
    if (step.ask) {
      const given = (await request("session/request_permission", {
        toolCall: { toolCallId, kind: "execute", title: step.run, rawInput },
        options: [
          { optionId: "once", name: "Yes", kind: "allow_once" },
          { optionId: "always", name: "Yes, for this session", kind: "allow_always" },
          { optionId: "no", name: "No", kind: "reject_once" },
        ],
      })) as { readonly outcome?: { readonly optionId?: string } } | null;
      if (!["once", "always"].includes(given?.outcome?.optionId ?? "")) {
        finish("failed");
        return;
      }
    }
    await pause(step.ms ?? 600, signal);
    const text = step.output ?? "";
    finish(signal.aborted || step.fails ? "failed" : "completed", [
      { type: "content", content: { type: "text", text } },
    ]);
  }
  await pause(STEP_MS, signal);
}

async function answer(method: string, params: Readonly<Record<string, unknown>>): Promise<object> {
  const id = String(params.sessionId);
  const session = sessions.get(id);
  switch (method) {
    case "initialize":
      return {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true, audio: false, embeddedContext: true },
        },
        authMethods: [],
        agentInfo: { name: "demo", version: "1" },
      };
    case "session/new":
    case "session/load":
    case "session/resume": {
      const isNew = method === "session/new";
      const sessionId = isNew ? crypto.randomUUID() : id;
      sessions.set(sessionId, { folder: String(params.cwd), stop: null });
      return {
        ...(isNew && { sessionId }),
        models: { currentModelId: MODEL.modelId, availableModels: [MODEL] },
      };
    }
    case "session/prompt": {
      if (!session) throw new Error("This session is not known.");
      const stop = new AbortController();
      session.stop = stop;
      const prompt = params.prompt as ReadonlyArray<{ readonly text?: string }>;
      const text = prompt.map((part) => part.text ?? "").join("\n");
      for (const step of stepsFor(text)) {
        if (stop.signal.aborted) break;
        await play(id, session.folder, step, stop.signal);
      }
      return { stopReason: stop.signal.aborted ? "cancelled" : "end_turn" };
    }
    case "session/close":
      session?.stop?.abort();
      return {};
    case "authenticate":
    case "session/set_mode":
    case "session/set_model":
      return {};
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim() === "") return;
  const {
    id,
    method,
    params = {},
    result,
  } = JSON.parse(line) as {
    readonly id?: string | number | null;
    readonly method?: string;
    readonly params?: Readonly<Record<string, unknown>>;
    readonly result?: unknown;
  };
  if (method === undefined) waiting.get(String(id))?.(result);
  else if (id === undefined || id === null) {
    if (method === "session/cancel") sessions.get(String(params.sessionId))?.stop?.abort();
  } else
    answer(method, params).then(
      (value) => send({ id, result: value }),
      (error: Error & { readonly code?: number }) =>
        send({ id, error: { code: error.code ?? -32603, message: error.message } }),
    );
});
