/** Runs T3's own `SshEnvironmentManager` against a spawner that only writes down what would have run. */
import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Net from "@t3tools/shared/Net";
import { SshPasswordPrompt } from "@t3tools/ssh/auth";
import { findLiveControlPath } from "@t3tools/ssh/command";
import { buildRemoteLaunchScript, SshEnvironmentManager } from "@t3tools/ssh/tunnel";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { LOCAL_SCOPES } from "../../scopes.ts";
import { FIND_SCRIPT, pairScript } from "../known/remote.ts";
import { layerReady } from "./ssh-ready.ts";
import { Allowed, layerAllowed, taskOf } from "./ssh-spawn.ts";

const RUNNER = { archiveVersion: "0.1.18" };
const target = { alias: "pi", hostname: "pi", username: null, port: 2222 };
const encoder = new TextEncoder();

interface Ran {
  readonly task: string;
  readonly script: string;
}

/** `shared`: the person's `ssh` keeps one connection open for all. */
const use = Effect.fn("use")(function* (start: string | null, shared: boolean) {
  const ran: Array<Ran> = [];
  const result = '{"remotePort":3773,"credential":"made-up"}\n';
  const answer = (args: string, isOurs: boolean) =>
    args.includes("-G")
      ? `hostname pi\nuser club\nport 2222\n${shared ? "controlpath /tmp/shared\n" : ""}`
      : // A login shell can greet with anything, and Tailscale answers in the form T3 waits for.
        `{"remotePort":"no"}\n{ hello }\nT3TUI serve {"Web":{}}\n${isOurs ? "T3TUI answer " : ""}${result}`;
  const recorder = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      if (!ChildProcess.isStandardCommand(command)) throw new Error("not one command");
      const task = taskOf(command);
      const { stdin } = command.options;
      const input = typeof stdin === "object" && "stream" in stdin ? stdin.stream : stdin;
      const script = Stream.isStream(input)
        ? yield* input.pipe(Stream.orDie, Stream.decodeText(), Stream.mkString)
        : "";
      ran.push({ task, script });
      const args = command.args.join(" ");
      const stays = args.includes("-L") && !args.includes("-O");
      const stdout = stays
        ? Stream.empty
        : Stream.make(encoder.encode(answer(args, start === null || task !== "launch")));
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        stdout,
        stderr: Stream.empty,
        all: stdout,
        exitCode: stays ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(0)),
        exitStatus: stays
          ? Effect.never
          : Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
        isRunning: Effect.succeed(stays),
        kill: () => Effect.void,
        stdin: Sink.drain,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void),
      });
    }),
  );
  const net = Layer.effect(
    Net.NetService,
    Effect.map(Net.NetService, (real) => ({
      ...real,
      hasListenerOnHost: () => Effect.succeed(true),
    })),
  ).pipe(Layer.provide(Net.layer));
  const layer = Layer.mergeAll(
    layerAllowed.pipe(
      Layer.provide(Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, recorder)),
    ),
    NodeCrypto.layer,
    net,
    SshPasswordPrompt.disabledLayer,
    SshEnvironmentManager.layer({ resolveCliRunner: Effect.succeed(RUNNER) }),
    // A T3 Code without the web app has nothing at `/`.
    layerReady.pipe(
      Layer.provide(
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, { pathname }) =>
            Effect.succeed(
              HttpClientResponse.fromWeb(
                request,
                new Response("{}", { status: pathname === "/" ? 503 : 200 }),
              ),
            ),
          ),
        ),
      ),
    ),
  ).pipe(Layer.provideMerge(NodeServices.layer));
  yield* Effect.gen(function* () {
    const manager = yield* SshEnvironmentManager;
    yield* manager.ensureEnvironment(target, { issuePairingToken: true });
    yield* findLiveControlPath(target);
    yield* manager.disconnectEnvironment(target);
  }).pipe(
    Effect.provideService(Allowed, { start, found: () => {} }),
    Effect.scoped,
    Effect.provide(layer),
  );
  return ran;
});

it.effect.each([false, true])(
  "without a yes no script of T3 runs on the other machine, a shared connection: %s",
  (shared) =>
    Effect.gen(function* () {
      const ran = yield* use(null, shared);
      const allowed = ["", FIND_SCRIPT, pairScript(LOCAL_SCOPES), "exit 0\n"];
      expect(ran.filter(({ script }) => !allowed.includes(script))).toEqual([]);
      expect(new Set(ran.map(({ task }) => task))).toEqual(
        new Set(["local", "launch", "pair", "script"]),
      );
    }),
);

it.effect("after a yes T3's own launch script runs, and only that one", () =>
  Effect.gen(function* () {
    const ran = yield* use("0.1.18", false);
    const own = buildRemoteLaunchScript(RUNNER);
    expect(ran.filter(({ task }) => task === "launch").map(({ script }) => script)).toEqual([own]);
    expect(ran.find(({ task }) => task === "pair")?.script).toBe(pairScript(LOCAL_SCOPES));
  }),
);

it.each([
  ["ssh", ["-o", "BatchMode=yes", "--", "pi", "sh", "-c", "'exec t3 serve'"]],
  ["ssh", ["-o", "RemoteCommand=t3 serve", "-N", "-L", "1:127.0.0.1:2", "--", "pi"]],
  ["ssh", ["-N", "-L", "1:127.0.0.1:2", "--", "pi", "t3", "serve"]],
  ["ssh", ["-o", "ProxyCommand=t3 serve", "-G", "--", "pi"]],
  ["ssh", ["pi", "t3 serve"]],
  ["scp", ["t3", "pi:"]],
])("a command in another form does not run: %s %j", (command, args) => {
  expect(taskOf(ChildProcess.make(command, args) as ChildProcess.StandardCommand)).toBe("unknown");
});
