/**
 * The microphone of the computer this program runs on, through a program that is there already. It writes plain sound to a
 * pipe and never to a file: when this client is gone, however that came, the pipe is closed and the recording ends with it.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/crypto-random-uuid, effecttsgo/global-timers -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  clientIsRunning,
  listFiles,
  privateFolder,
  removeFile,
  thisClient,
} from "../../client/files.ts";
import type { Kept } from "../kept.ts";
import { COMMAND } from "../../name.ts";

const RATE = 16_000;
const BYTES = 2;
export const LONGEST_MS = 5 * 60_000;
const MOST = (LONGEST_MS / 1_000) * RATE * BYTES;
const HEADER = 44;
/** A program without a microphone ends at once, and then the next one is asked. */
const STARTS_MS = 1_500;

type Program = readonly [name: string, ...options: ReadonlyArray<string>];
const RAW = ["-f", "s16le", "pipe:1"];
const LINUX: ReadonlyArray<Program> = [
  ["parecord", "--raw", `--rate=${RATE}`, "--channels=1", "--format=s16le", "--latency-msec=60"],
  ["pw-record", "--rate", `${RATE}`, "--channels", "1", "--format", "s16", "-"],
  ["arecord", "-q", "-t", "raw", "-f", "S16_LE", "-r", `${RATE}`, "-c", "1"],
  ["ffmpeg", "-v", "error", "-f", "pulse", "-i", "default", "-ac", "1", "-ar", `${RATE}`, ...RAW],
];
const MAC: ReadonlyArray<Program> = [
  [
    "rec",
    "-q",
    "-t",
    "raw",
    "-r",
    `${RATE}`,
    "-c",
    "1",
    "-b",
    "16",
    "-e",
    "signed-integer",
    "-L",
    "-",
  ],
  [
    "ffmpeg",
    "-v",
    "error",
    "-f",
    "avfoundation",
    "-i",
    ":default",
    "-ac",
    "1",
    "-ar",
    `${RATE}`,
    ...RAW,
  ],
];
// oxlint-disable-next-line t3code/no-global-process-runtime -- no Effect in this layer
const isMac = process.platform === "darwin";
/** The names to install, for a sentence. */
export const RECORD_PROGRAMS = isMac
  ? "sox or ffmpeg"
  : "parecord (pulseaudio-utils), pw-record (pipewire) or arecord (alsa-utils)";

export interface Recording {
  readonly path: string;
  readonly since: number;
  /** In milliseconds, by the sound that came and not by a clock. */
  readonly length: () => number;
  /** How loud it is now, 0 to 1. */
  readonly level: () => number;
  /** Whether anything but silence was heard. */
  readonly heard: () => boolean;
  /** Ends it and leaves the file. */
  readonly stop: () => void;
  /** Ends it and takes the file away. */
  readonly drop: () => void;
}

const folderOf = (kept: Kept) =>
  kept.folder === null
    ? NodePath.join(NodeOS.tmpdir(), `${COMMAND}-voice-${process.pid}`)
    : NodePath.join(NodePath.dirname(kept.folder), "voice");

/** What a client left that is not there any more. */
export function clearRecordings(kept: Kept): void {
  if (kept.folder === null) return;
  for (const file of listFiles(folderOf(kept), ".wav"))
    if (!clientIsRunning(NodePath.basename(file).split("_")[0] ?? "")) removeFile(file);
}

function header(bytes: number): Buffer {
  const head = Buffer.alloc(HEADER);
  head.write("RIFF", 0);
  head.writeUInt32LE(HEADER - 8 + bytes, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * BYTES, 28);
  head.writeUInt16LE(BYTES, 32);
  head.writeUInt16LE(8 * BYTES, 34);
  head.write("data", 36);
  head.writeUInt32LE(bytes, 40);
  return head;
}

const loudnessOf = (part: Buffer): number => {
  let most = 0;
  for (let at = 0; at + 1 < part.length; at += BYTES)
    most = Math.max(most, Math.abs(part.readInt16LE(at)));
  return most / 32_768;
};
const QUIET = 0.01;

/** The first program that brings sound, or null. */
export async function startRecording(
  kept: Kept,
  now: () => number,
  /** It ended without being asked to: after five minutes, or because its program did. */
  ended: () => void,
  programs: ReadonlyArray<Program> = isMac ? MAC : LINUX,
): Promise<Recording | null> {
  for (const program of programs) {
    const started = await attempt(program, kept, now, ended);
    if (started !== null) return started;
  }
  return null;
}

function attempt(
  [name, ...options]: Program,
  kept: Kept,
  now: () => number,
  ended: () => void,
): Promise<Recording | null> {
  return new Promise((resolve) => {
    const path = NodePath.join(
      privateFolder(folderOf(kept)),
      `${thisClient}_${crypto.randomUUID()}.wav`,
    );
    const file = NodeFS.openSync(path, "wx", 0o600);
    NodeFS.writeSync(file, header(0));
    const child = NodeChildProcess.spawn(name, options, { stdio: ["ignore", "pipe", "ignore"] });
    let size = 0;
    let level = 0;
    let heard = false;
    let state: "starting" | "running" | "over" = "starting";
    const kill = () => child.kill("SIGKILL");
    process.once("exit", kill);
    const end = () => {
      if (state === "over") return;
      state = "over";
      clearTimeout(limit);
      process.off("exit", kill);
      kill();
      NodeFS.writeSync(file, header(size), 0, HEADER, 0);
      NodeFS.closeSync(file);
    };
    const recording: Recording = {
      path,
      since: now(),
      length: () => (size / BYTES / RATE) * 1_000,
      level: () => level,
      heard: () => heard,
      stop: end,
      drop: () => {
        end();
        removeFile(path);
      },
    };
    const none = () => {
      recording.drop();
      resolve(null);
    };
    const limit = setTimeout(() => state === "starting" && none(), STARTS_MS);
    const over = () => {
      if (state === "over") return;
      if (state === "starting") none();
      else {
        end();
        ended();
      }
    };
    child.once("error", over);
    child.once("close", over);
    child.stdout.on("data", (part: Buffer) => {
      if (state === "over") return;
      const taken = part.subarray(0, MOST - size);
      NodeFS.writeSync(file, taken);
      size += taken.length;
      level = loudnessOf(taken);
      heard ||= level > QUIET;
      if (state === "starting") {
        state = "running";
        clearTimeout(limit);
        resolve(recording);
      }
      if (size >= MOST) over();
    });
  });
}
