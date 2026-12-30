/**
 * Plays one stream of MP3 as it comes. The program gets the sound on its input, so no address stands in the list of
 * processes, and it ends with this client because its input does.
 */
// oxlint-disable effecttsgo/node-builtin-import -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import type * as NodeStream from "node:stream";
import type { Speaking } from "../../client/areas/voice/types.ts";

type Program = (speed: number) => readonly [name: string, ...options: ReadonlyArray<string>] | null;
const PROGRAMS: ReadonlyArray<Program> = [
  (speed) => [
    "mpv",
    "--no-config",
    "--load-scripts=no",
    "--ytdl=no",
    "--no-video",
    "--no-terminal",
    `--speed=${speed}`,
    "-",
  ],
  (speed) => [
    "ffplay",
    "-v",
    "quiet",
    "-nodisp",
    "-autoexit",
    "-protocol_whitelist",
    "pipe",
    "-f",
    "mp3",
    "-af",
    `atempo=${speed}`,
    "-i",
    "pipe:0",
  ],
  // It cannot play faster without playing higher.
  (speed) => (speed === 1 ? ["mpg123", "-q", "-"] : null),
];
export const PLAY_PROGRAMS = "mpv, ffplay (ffmpeg) or mpg123";

export interface Playing {
  /** null when it was heard to its end or stopped, a sentence when not. */
  readonly over: Promise<string | null>;
  readonly stop: () => void;
}

/** The first program that is there. */
async function start(
  speed: number,
): Promise<NodeChildProcess.ChildProcessByStdio<NodeStream.Writable, null, null> | null> {
  for (const program of PROGRAMS) {
    const command = program(speed);
    if (command === null) continue;
    const [name, ...options] = command;
    const child = NodeChildProcess.spawn(name, options, { stdio: ["pipe", "ignore", "ignore"] });
    child.stdin.on("error", () => {});
    const works = await new Promise<boolean>((resolve) => {
      child.once("spawn", () => resolve(true));
      child.once("error", () => resolve(false));
    });
    if (works) return child;
  }
  return null;
}

const ready = (speaking: Speaking) =>
  new Promise<void>((resolve) => {
    const look = () => {
      if (speaking.get().state === "preparing") return;
      stop();
      resolve();
    };
    const stop = speaking.subscribe(look);
    queueMicrotask(look);
  });

export function play(speaking: Speaking): Playing {
  let child: Awaited<ReturnType<typeof start>> = null;
  let isStopped = false;
  let release = () => {};
  const stopped = new Promise<void>((resolve) => (release = resolve));
  const kill = () => child?.kill("SIGKILL");
  const stop = () => {
    isStopped = true;
    speaking.close();
    kill();
    release();
  };
  const run = async (): Promise<string | null> => {
    await Promise.race([ready(speaking), stopped]);
    const { state, problem, rate } = speaking.get();
    if (isStopped) return null;
    if (state === "failed") return problem ?? "It could not be read aloud.";
    child = await start(rate ?? 1);
    if (child === null) return `Nothing here can play sound. It needs ${PLAY_PROGRAMS}.`;
    const player = child;
    // Somebody can have changed their mind while it was started.
    if (isStopped) {
      kill();
      return null;
    }
    process.once("exit", kill);
    const ended = new Promise<number | null>((resolve) => player.once("exit", resolve));
    let isGone = false;
    void ended.then(() => (isGone = true));
    try {
      while (!isStopped && !isGone) {
        // Whoever stops it or its player does not wait for a piece that is still made.
        const piece = await Promise.race([speaking.next(), stopped, ended]);
        if (isStopped || isGone || piece === null || typeof piece !== "object") break;
        if (!piece.ok) {
          // What came until then is heard, and then somebody knows that it was not all.
          player.stdin.end();
          await ended;
          return piece.message;
        }
        if (piece.bytes === null) break;
        if (!player.stdin.write(piece.bytes))
          await Promise.race([
            new Promise((resolve) => player.stdin.once("drain", resolve)),
            ended,
          ]);
      }
      player.stdin.end();
      const code = await ended;
      return isStopped || code === 0
        ? null
        : "The program that plays the sound ended before it was through.";
    } finally {
      process.off("exit", kill);
      kill();
    }
  };
  return { over: run().finally(() => speaking.close()), stop };
}
