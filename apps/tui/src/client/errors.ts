/** Every failure as one plain sentence a person can act on. */
import "./i18n.ts";
import {
  type ConnectionFailureCause,
  type EnvironmentConnectionPresentation,
  connectionErrorText,
} from "@t3tools/client-runtime/connection";
import {
  errorDisplayMessage,
  isTransportConnectionErrorMessage,
} from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { GitCommandError, GitManagerError } from "@t3tools/contracts/git";
import * as Schema from "effect/Schema";
import { withoutNumbers, withTitles } from "./sentence.ts";
import type { Failure, Result } from "./types.ts";

export const failure = (message: string): Failure => ({ ok: false, message });
export const done: Result = { ok: true };

let titleOf: (threadId: string) => string | null = () => null;
/** Refusals of T3 name threads by their ids. Whoever knows the threads says what they are called. */
export const nameThreads = (find: typeof titleOf) => {
  titleOf = find;
};

const asSentence = (message: string) => {
  const line = withoutNumbers(withTitles(message.trim().split("\n")[0]!.trim(), titleOf));
  return /[.!?…]$/u.test(line) ? line : `${line}.`;
};

export const notConnected = (host: string) => `${host} is not connected. Ctrl+R tries it now.`;

/** One sentence wherever something is only shown because the access here is narrow. */
export const onlyRead = (host: string) => `You may only read on ${host}. Pair again for more.`;

const noAccess = (host: string) =>
  `${host} no longer accepts this client. Sign in again or remove it.`;

const anotherT3 = (host: string) =>
  `Another T3 Code answers at the address of ${host}. Connect it again.`;

/** What client-runtime says of a machine in words for its makers, with ids of credentials and installations. */
function aboutAccess(message: string | null, host: string): string | null {
  if (
    /^(?:Connection (?:credential|profile) .+ is unavailable|Could not authorize the environment request|The environment session was revoked)/u.test(
      message ?? "",
    )
  )
    return noAccess(host);
  if (/^This address now runs a different T3 Code install/u.test(message ?? ""))
    return anotherT3(host);
  return /^The environment credential is invalid/u.test(message ?? "")
    ? "This link or code was used already or has run out. Ask for a new one."
    : null;
}

const isGitError = Schema.is(GitCommandError);
const isGitManagerError = Schema.is(GitManagerError);

/** What stands in front of the reason: the address that was asked, the kind of error, the name of the operation. */
const plainReason = (message: string) =>
  message
    .replace(/^Failed to fetch remote environment endpoint \S+ \((?:\w+: )?(.*)\)\.?$/su, "$1")
    .replace(/^(?:Pull request|Issue) operation \w+ failed: /u, "");

const SAYS_NOTHING = /failed\.?$|non-zero status/u;
const GIT_HINTS: Partial<Record<NonNullable<GitCommandError["reason"]>, string>> = {
  authentication_failed: "The remote refused the sign-in. Sign in to it on that machine.",
  config_locked:
    "Another Git process holds the repository's settings. Wait until it is done, then try again.",
  not_a_repository: "This folder is not a Git repository.",
  path_already_exists: "Something with this name is already in that place.",
  ref_name_conflict:
    "A branch cannot be named like the folder of another one. Choose another name.",
  tag_would_be_clobbered: "A tag of the remote differs from the one here. Fetch the tags yourself.",
  branch_already_exists: "A branch with this name is already there. Choose another name.",
  branch_checked_out_in_worktree: "This branch is open in another worktree.",
  host_key_unverified:
    "That machine does not know the remote's host yet. Connect to it once with SSH.",
  push_hook_failed: "The repository's push hook refused it.",
  push_rejected_by_remote: "The remote refused the push. The branch may be protected.",
  push_rejected_non_fast_forward: "The remote has commits you do not have. Pull first.",
  ref_not_found: "This branch is not there.",
  remote_unreachable: "The remote does not answer. Check that machine's network.",
};

export function errorSentence(error: unknown, host: string, fallback: string): string {
  const tag =
    typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "";
  if (tag === "EnvironmentAuthorizationError")
    return `This client may not do that on ${host}. Pair it again there with more access.`;
  if (isGitError(error)) {
    const hint = error.reason && GIT_HINTS[error.reason];
    // Git's own words never reach a client, so without a known reason the caller knows best what failed.
    return hint ?? (SAYS_NOTHING.test(error.detail) ? fallback : asSentence(error.detail));
  }
  // Its message begins with the name of the operation.
  const message = isGitManagerError(error) ? error.detail : errorDisplayMessage(error);
  const access = aboutAccess(message, host);
  if (access !== null) return access;
  if (tag === "EnvironmentNotRegisteredError" || isTransportConnectionErrorMessage(message))
    return notConnected(host);
  const silent = /^Failed to fetch remote environment endpoint (\S+) \(.*Transport error/u.exec(
    message ?? "",
  )?.[1];
  if (silent !== undefined)
    return `Nothing answered at ${new URL(silent).origin}. Check the address, and that T3 Code runs there.`;
  // Said of a project whatever went wrong with it.
  return message === null || message === "Failed to mutate project."
    ? fallback
    : asSentence(plainReason(message));
}

/** The exit code of a Git that failed for a reason T3 has no word for. It keeps Git's own words on the server. */
export const unexplainedExit = (error: unknown): number | null =>
  isGitError(error) &&
  (error.reason === undefined || error.reason === "push_rejected_by_remote") &&
  (error.reason !== undefined || SAYS_NOTHING.test(error.detail))
    ? (error.exitCode ?? 1)
    : null;

export function commandResult(
  result: AtomCommandResult<unknown, unknown>,
  host: string,
  fallback: string,
): Result {
  if (result._tag === "Success") return done;
  if (isAtomCommandInterrupted(result)) return failure(notConnected(host));
  return failure(errorSentence(squashAtomCommandFailure(result), host, fallback));
}

const ADDRESS = /https?:\/\/|\bendpoint\b/iu;
const UNEXPECTED = /returned an invalid|undeclared status|HTTP \d{3}/iu;
/** The machine answered a question just before, so this is about what stands between. */
const NO_SOCKET = /could not establish a WebSocket connection/u;

/** Addresses and words for makers stay in the details of the machine, which have T3's whole report. */
function aboutHost(reason: string, label: string, isRetrying: boolean): string {
  const access = aboutAccess(reason, label);
  if (access !== null) return access;
  if (/^That host reaches .*, a different machine/u.test(reason)) return anotherT3(label);
  if (NO_SOCKET.test(reason))
    return `${label} answers, but no lasting connection comes up.${isRetrying ? " T3 is trying again." : ""}`;
  if (!ADDRESS.test(reason)) return asSentence(reason);
  const what = UNEXPECTED.test(reason) ? "answers, but not as T3 Code does" : "does not answer";
  return `${label} ${what}.${isRetrying ? " T3 is trying again." : ""}`;
}

export function hostAnswers(connection: EnvironmentConnectionPresentation): boolean {
  const reason = connectionErrorText(connection) ?? "";
  return NO_SOCKET.test(reason) || UNEXPECTED.test(reason);
}

/** What may be behind it that a machine does not answer. null when that is not what went wrong. */
export function hostSilence(
  label: string,
  connection: EnvironmentConnectionPresentation,
): string | null {
  const reason = connectionErrorText(connection);
  if (connection.phase !== "reconnecting" || connection.awaitingApproval || reason === null)
    return null;
  if (aboutAccess(reason, label) !== null) return null;
  if (NO_SOCKET.test(reason))
    return "It is there, but no lasting connection comes up. A proxy or a firewall in between may stop it.";
  if (UNEXPECTED.test(reason)) return "Something answers at its address, but not as T3 Code does.";
  if (/timed out after|did not respond/u.test(reason))
    return "Nothing came back in time. The machine may be asleep, very busy or out of reach, or its address may be another one now.";
  if (ADDRESS.test(reason) || /did not answer on any saved route/u.test(reason))
    return "Nothing answers at its address. T3 Code may not run there, the machine may be off, or its address may be another one now.";
  return asSentence(reason);
}

export function hostProblem(
  label: string,
  connection: EnvironmentConnectionPresentation,
  cause: ConnectionFailureCause | undefined,
): string | null {
  switch (connection.phase) {
    case "connected":
    case "connecting":
    case "available":
      return null;
    case "offline":
      return `${label} is offline. Check the network, then press Ctrl+R.`;
    case "reconnecting": {
      const reason = connectionErrorText(connection);
      return reason === null
        ? `The connection to ${label} dropped. T3 is trying again.`
        : aboutHost(reason, label, true);
    }
    case "error":
    case "unsupported": {
      if (cause === "session_revoked") return noAccess(label);
      if (cause === "session_expired")
        return `This client's access to ${label} has run out. Sign in again.`;
      const reason = connectionErrorText(connection);
      return reason === null
        ? `${label} refused the connection. Run \`t3 pair\` there and pair it again.`
        : aboutHost(reason, label, false);
    }
  }
}
