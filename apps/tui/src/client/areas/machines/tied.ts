/**
 * An SSH tunnel that ends with this program, also when nobody is left to end it: after a closed window, a crash or
 * `kill -9`. The system closes the pipe to the tunnel with the program, whatever ended it, and a small shell in between
 * notices. `ssh` itself does not look at its input here.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { COMMAND } from "../../../name.ts";

/** Passes on how `ssh` ended. It waits with what the shell has built in, so that no process of its own stays behind. */
const WHILE_READ = `exec 3<&0 </dev/null
"$@" 3<&- &
ssh=$!
( while read -r line <&3; do :; done; kill "$ssh" ) 2>/dev/null &
watcher=$!
exec 3<&-
wait "$ssh"
code=$?
kill "$watcher" 2>/dev/null
exit "$code"`;

/** Only a tunnel stays: `-N` is `ssh` without a command. Everything else ends by itself. */
const tied = (command: ChildProcess.Command): ChildProcess.Command =>
  ChildProcess.isStandardCommand(command) && command.args.includes("-N")
    ? ChildProcess.make(
        "/bin/sh",
        ["-c", WHILE_READ, `${COMMAND}-tunnel`, command.command, ...command.args],
        { ...command.options, stdin: { stream: Stream.never, endOnDone: false } },
      )
    : command;

export const layerTied = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.map(ChildProcessSpawner.ChildProcessSpawner, ({ spawn }) =>
    ChildProcessSpawner.make((command) => spawn(tied(command))),
  ),
);
