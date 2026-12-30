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
import type { Failure, Result } from "./types.ts";

export const failure = (message: string): Failure => ({ ok: false, message });
export const done: Result = { ok: true };

const asSentence = (message: string) => {
  const line = message.trim().split("\n")[0]!.trim();
  return /[.!?…]$/u.test(line) ? line : `${line}.`;
};

export const notConnected = (host: string) =>
  `${host} is not connected. Wait for it or press retry.`;

const isGitError = Schema.is(GitCommandError);
const isGitManagerError = Schema.is(GitManagerError);

const SAYS_NOTHING = /failed\.?$|non-zero status/u;
const GIT_HINTS: Partial<Record<NonNullable<GitCommandError["reason"]>, string>> = {
  authentication_failed: "The remote refused the sign-in. Sign in to it on that machine.",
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
  if (tag === "EnvironmentNotRegisteredError" || isTransportConnectionErrorMessage(message))
    return notConnected(host);
  return message === null ? fallback : asSentence(message);
}

export function commandResult(
  result: AtomCommandResult<unknown, unknown>,
  host: string,
  fallback: string,
): Result {
  if (result._tag === "Success") return done;
  if (isAtomCommandInterrupted(result)) return failure(notConnected(host));
  return failure(errorSentence(squashAtomCommandFailure(result), host, fallback));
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
      return `${label} is offline. Check the network, then press retry.`;
    case "reconnecting": {
      const reason = connectionErrorText(connection);
      return reason === null
        ? `The connection to ${label} dropped. T3 is trying again.`
        : asSentence(reason);
    }
    case "error":
    case "unsupported": {
      if (cause === "session_revoked")
        return `This client's access to ${label} was taken away. Sign in again to use it.`;
      if (cause === "session_expired")
        return `This client's access to ${label} has run out. Sign in again.`;
      const reason = connectionErrorText(connection);
      return reason === null
        ? `${label} refused the connection. Run \`t3 pair\` there and pair it again.`
        : asSentence(reason);
    }
  }
}
