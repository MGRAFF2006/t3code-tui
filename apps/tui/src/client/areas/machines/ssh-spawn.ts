/**
 * Decides what may happen on the other machine. T3's `SshEnvironmentManager` finds, installs, starts, updates and stops T3
 * Code there in one script, without a way to choose. Its tunnel, its sign-in and its questions are what we want, so its
 * scripts are exchanged here, at the only place they all pass: only after a yes does T3's own launch script run.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { FIND_SCRIPT, pairScript } from "../known/remote.ts";
import { LOCAL_SCOPES } from "../../scopes.ts";

export interface Allowed {
  /** A person said yes to starting this version there, and to installing it where it is missing. */
  readonly start: string | null;
  /** Gets what the look at the machine printed. */
  readonly found: (output: string) => void;
}
export const Allowed = Context.Reference<Allowed>("t3-tui/SshAllowed", {
  defaultValue: () => ({ start: null, found: () => {} }),
});

type Task = "launch" | "pair" | "other" | "none";
/** From the forms in packages/ssh/src/tunnel.ts: `remoteLoginShellArgs` with and without words, and plain `sh -s`. */
export function taskOf({ command, args }: ChildProcess.StandardCommand): Task {
  const at = args.indexOf("--");
  // `-N` is the tunnel, `-G` and `-O` ask `ssh` itself.
  if (!/(?:^|[\\/])ssh(?:\.exe)?$/u.test(command) || at < 0 || args.length <= at + 2) return "none";
  const last = args.at(-1);
  if (typeof last !== "string") return "other";
  // The tunnel through a connection that `ssh` shares: it stays open as long as this does.
  if (last.startsWith("sh -c 'exec cat ")) return "none";
  if (last.includes("exec sh -s -- ")) return "launch";
  return last.includes('exec sh -s"') ? "pair" : "other";
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const withScript = (command: ChildProcess.StandardCommand, script: string) =>
  ChildProcess.make(command.command, command.args, {
    ...command.options,
    stdin: { stream: Stream.make(encoder.encode(script)), endOnDone: true },
  });

/** What T3 would stop there goes on: its agents may work, and the person was told that it stays. */
const NOTHING = "exit 0\n";

export const layerAllowed = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.map(ChildProcessSpawner.ChildProcessSpawner, ({ spawn }) =>
    ChildProcessSpawner.make((command) =>
      Effect.gen(function* () {
        if (!ChildProcess.isStandardCommand(command)) return yield* spawn(command);
        const { start, found } = yield* Allowed;
        const task = taskOf(command);
        if (task === "none" || (task === "launch" && start !== null)) return yield* spawn(command);
        const handle = yield* spawn(
          withScript(
            command,
            task === "launch" ? FIND_SCRIPT : task === "pair" ? pairScript(LOCAL_SCOPES) : NOTHING,
          ),
        );
        if (task !== "launch") return handle;
        let output = "";
        return ChildProcessSpawner.makeHandle({
          ...handle,
          stdout: handle.stdout.pipe(
            Stream.tap((bytes) =>
              Effect.sync(() => {
                output += decoder.decode(bytes, { stream: true });
                found(output);
              }),
            ),
          ),
        });
      }),
    ),
  ),
);
