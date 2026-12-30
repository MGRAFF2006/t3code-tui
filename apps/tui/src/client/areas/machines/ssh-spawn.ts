/**
 * Decides what may happen on the other machine. T3's `SshEnvironmentManager` finds, installs, starts, updates and stops T3
 * Code there in one script, without a way to choose. Its tunnel, its sign-in and its questions are what we want, so its
 * scripts are exchanged here, at the only place they all pass: only after a yes does T3's own launch script run. A command in a
 * form that is not known never runs.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { answerOf, FIND_SCRIPT, pairScript } from "../known/remote.ts";
import { LOCAL_SCOPES } from "../../scopes.ts";

export interface Allowed {
  /** A person said yes to starting this version there, and to installing it where it is missing. */
  readonly start: string | null;
  /** Gets what the look at the machine printed. */
  readonly found: (output: string) => void;
}
export const Allowed = Context.Reference<Allowed>("terminal/SshAllowed", {
  defaultValue: () => ({ start: null, found: () => {} }),
});

/** `local` runs nothing over there. `unknown` is a form that nobody here has read, so it does not run at all. */
type Task = "launch" | "pair" | "script" | "local" | "unknown";

const OPTIONS =
  /^(?:BatchMode|ConnectTimeout|ControlMaster|ControlPath|ControlPersist|ExitOnForwardFailure|ProxyCommand=false$|RemoteCommand=none$|RequestTTY|ServerAliveCountMax|ServerAliveInterval)(?:=|$)/u;
/** From `remoteLoginShellArgs`. With words behind it this is the launch script, without them the one for access. */
const LOGIN_SHELL =
  /^'case "\$\{SHELL##\*\/\}" in bash\|zsh\|ksh\|fish\|nu\) exec "\$SHELL" -l -c "exec sh -s( -- [\w -]+)?" ;; \*\) exec sh -l -s\1 ;; esac'$/u;

/** The flags before the host, or null when one is not known. An option of `ssh` can run a command too. */
function flagsOf(args: ReadonlyArray<string>): ReadonlySet<string> | null {
  const flags = new Set<string>();
  for (let at = 0; at < args.length; at += 1) {
    const flag = args[at]!;
    if (["-G", "-N", "-T", "-n"].includes(flag)) flags.add(flag);
    else {
      const value = args[(at += 1)] ?? "";
      const known =
        (flag === "-o" && OPTIONS.test(value)) ||
        (flag === "-p" && /^\d+$/u.test(value)) ||
        (flag === "-F" && value === "none") ||
        (flag === "-O" && ["check", "cancel"].includes(value)) ||
        (flag === "-L" && /^[\w.:[\]]+$/u.test(value));
      if (!known) return null;
      flags.add(flag);
    }
  }
  return flags;
}

/** Every form that packages/ssh has, each one exactly. `ssh-spawn.test.ts` takes them from there. */
export function taskOf({ command, args: words }: ChildProcess.StandardCommand): Task {
  const args = words.map((word) => (typeof word === "string" ? word : ""));
  if (!/(?:^|[\\/])ssh(?:\.exe)?$/u.test(command)) return "unknown";
  if (args.length === 1 && args[0] === "-V") return "local";
  const at = args.indexOf("--");
  const flags = at < 0 ? null : flagsOf(args.slice(0, at));
  if (flags === null || !args[at + 1]) return "unknown";
  const there = args.slice(at + 2);
  const isTunnel = flags.has("-L") && !flags.has("-G") && !flags.has("-O");
  if (there.length === 0)
    return flags.has("-G") || flags.has("-O") || (isTunnel && flags.has("-N"))
      ? "local"
      : "unknown";
  // A tunnel through a connection that `ssh` shares stays open as long as this does.
  if (isTunnel) return there.join(" ") === "sh -c 'exec cat >/dev/null'" ? "local" : "unknown";
  if (flags.has("-G") || flags.has("-O") || flags.has("-N")) return "unknown";
  if (there.join(" ") === "sh -s") return "script";
  const shell = there.length === 3 && there[0] === "sh" && there[1] === "-c" ? there[2]! : "";
  const match = LOGIN_SHELL.exec(shell);
  return match ? (match[1] === undefined ? "pair" : "launch") : "unknown";
}

const encoder = new TextEncoder();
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
        if (task === "unknown")
          return yield* PlatformError.badArgument({
            module: "ChildProcess",
            method: "spawn",
            description: "T3 wants to run something over SSH that this program does not know.",
          });
        if (task === "local") return yield* spawn(command);
        const isOfT3 = task === "launch" && start !== null;
        const script =
          task === "launch" ? FIND_SCRIPT : task === "pair" ? pairScript(LOCAL_SCOPES) : NOTHING;
        const handle = yield* spawn(isOfT3 ? command : withScript(command, script));
        const decoder = new TextDecoder();
        let output = "";
        const read = handle.stdout.pipe(
          Stream.tap((bytes) =>
            Effect.sync(() => {
              output += decoder.decode(bytes, { stream: true });
              if (task === "launch" && !isOfT3) found(output);
            }),
          ),
        );
        const answer = Stream.sync(() =>
          encoder.encode(answerOf(output, isOfT3 ? "of T3" : "ours")),
        );
        return ChildProcessSpawner.makeHandle({
          ...handle,
          stdout: Stream.concat(Stream.drain(read), answer),
        });
      }),
    ),
  ),
);
