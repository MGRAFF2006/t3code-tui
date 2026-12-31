/** Finds the T3 server of this machine and gets a one-time pairing code from its owner's own command line. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- plain host access before any connection exists
import "./tests-have-no-home.ts";
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import { readText } from "./files.ts";
import {
  canCheckProcesses,
  type OwnerCommand,
  ownerCommands,
  processProblem,
  wasReplaced,
} from "./local-process.ts";
import { LOCAL_SCOPES } from "./scopes.ts";
import type { Failure } from "./types.ts";
import { NAME } from "../name.ts";

const PROBE_TIMEOUT_MS = 3_000;
const COMMAND_TIMEOUT_MS = 30_000;

/** What a server wrote about itself. Not to be trusted before `processProblem` agrees. */
export interface RunningServer {
  readonly origin: string;
  readonly pid: number;
  /** Changes with every start of the server. */
  readonly startedAt: string;
  readonly version: string | null;
}

export interface LocalServer extends RunningServer {
  readonly home: string;
  readonly environmentId: string;
}

/** The installed command would have to change the database that the older server still uses, so it refuses. */
const UPDATED = "T3 Code was updated while it was running. Restart it, or pair with a link.";
/** From `ServerOwnsDatabaseError` in apps/server/src/persistence/Sqlite.ts, which has no code of its own. */
const REFUSES_OLDER_SERVER = /ServerOwnsDatabaseError|would change its database schema/u;

const failure = (message: string): Failure => ({ ok: false, message });
const NOT_RUNNING =
  "No T3 Code server runs on this machine. Open T3 Code or run `t3 serve`, then try again.";

/** The checks that make a silent sign-in safe read /proc, which only Linux has. */
const PAIR_INSTEAD =
  "This client signs in by itself only on Linux. Run `t3 pair` and connect with the link it prints.";

export const t3Home = (override?: string) =>
  NodePath.resolve(override ?? (process.env.T3CODE_HOME || NodePath.join(NodeOS.homedir(), ".t3")));

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function parse(text: string | null): Record<string, unknown> {
  try {
    return record(JSON.parse(text ?? "null"));
  } catch {
    return {};
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** What the server wrote about itself, without asking it. */
export function readRunningServer(home: string): RunningServer | null {
  let text: string | null;
  try {
    text = readText(NodePath.join(home, "userdata", "server-runtime.json"));
  } catch {
    return null;
  }
  const { origin, pid, startedAt, serverVersion } = parse(text);
  if (typeof origin !== "string" || typeof pid !== "number" || !URL.canParse(origin)) return null;
  if (!isAlive(pid)) return null;
  return {
    origin: new URL(origin).origin,
    pid,
    startedAt: String(startedAt),
    version: typeof serverVersion === "string" ? serverVersion : null,
  };
}

/** Whose server lives in this home. A server writes it on its first start and keeps it. */
export const environmentIdOf = (home: string): string | undefined =>
  readText(NodePath.join(home, "userdata", "environment-id"))?.trim();

export async function findLocalServer(home: string): Promise<LocalServer | Failure> {
  const running = readRunningServer(home);
  if (running === null) return failure(NOT_RUNNING);
  if (!canCheckProcesses()) return failure(PAIR_INSTEAD);
  const problem = processProblem(running);
  if (problem !== null)
    return failure(
      problem === "not yours"
        ? "The T3 Code server on this machine belongs to another account. Pair with it by link instead."
        : NOT_RUNNING,
    );
  let descriptor: Record<string, unknown>;
  try {
    const response = await fetch(`${running.origin}/.well-known/t3/environment`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: "error",
    });
    if (!response.ok) return failure(NOT_RUNNING);
    descriptor = record(await response.json());
  } catch {
    return failure("T3 Code on this machine does not answer. It may still be starting; try again.");
  }
  const { environmentId, orchestrationProtocolVersion: protocol = 1 } = descriptor;
  // A reused process id or port can belong to something else. Nothing secret is sent before this.
  const expected = environmentIdOf(home);
  if (typeof environmentId !== "string" || environmentId !== expected)
    return failure(
      `Another program answers at ${running.origin} instead of this machine's T3 Code. Restart T3 Code.`,
    );
  if (protocol !== ORCHESTRATION_PROTOCOL_VERSION)
    return failure(
      Number(protocol) < ORCHESTRATION_PROTOCOL_VERSION
        ? "T3 Code on this machine is too old for this client. Update T3 Code."
        : "T3 Code on this machine is newer than this client. Update the terminal client.",
    );
  return { ...running, home, environmentId };
}

const run = (command: OwnerCommand, args: ReadonlyArray<string>) =>
  new Promise<{ readonly stdout: string | null; readonly outdated: boolean }>((resolve) => {
    // Settings meant for another server must not redirect the command.
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith("T3CODE_") && !name.startsWith("ELECTRON_"),
      ),
    );
    NodeChildProcess.execFile(
      command.file,
      [...command.args, ...args],
      {
        env: { ...inherited, ...command.env },
        timeout: COMMAND_TIMEOUT_MS,
        windowsHide: true,
        cwd: NodeOS.homedir(),
      },
      (error, stdout, stderr) =>
        resolve({
          stdout: error ? null : stdout,
          outdated: error !== null && REFUSES_OLDER_SERVER.test(`${stdout}${stderr}`),
        }),
    );
  });

/** A one-time code valid for five minutes. It stays in memory and is spent at once. */
export async function issuePairingCode(
  server: LocalServer,
): Promise<{ readonly ok: true; readonly code: string } | Failure> {
  const commands = ownerCommands(server);
  const issue = [
    "auth",
    "pairing",
    "create",
    "--base-dir",
    server.home,
    "--ttl",
    "5m",
    "--label",
    NAME,
    "--json",
  ];
  const scopes = LOCAL_SCOPES.flatMap((scope) => ["--scope", scope]);
  for (const command of commands)
    // An older server may not know a newer scope. Its own default is never wider than the list.
    for (const args of [[...issue, ...scopes], issue]) {
      const { stdout, outdated } = await run(command, args);
      if (outdated) return failure(UPDATED);
      const { credential } = parse(stdout);
      if (typeof credential !== "string" || credential === "") continue;
      // The code goes to this address next, so the process behind it is checked once more.
      return processProblem(server) === null
        ? { ok: true, code: credential }
        : failure("T3 Code restarted meanwhile. Try again.");
    }
  if (wasReplaced(server.pid)) return failure(UPDATED);
  return failure(
    commands.length === 0
      ? "The command of this machine's T3 Code was not found. Open T3 Code once, then try again."
      : "T3 Code did not issue access to this client. Restart T3 Code, then try again.",
  );
}
