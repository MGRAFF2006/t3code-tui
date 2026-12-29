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
import type { Failure, Result } from "./types.ts";

export const failure = (message: string): Failure => ({ ok: false, message });
export const done: Result = { ok: true };

const asSentence = (message: string) => {
  const line = message.trim().split("\n")[0]!.trim();
  return /[.!?…]$/u.test(line) ? line : `${line}.`;
};

export const notConnected = (host: string) =>
  `${host} is not connected. Wait for it or press retry.`;

export function errorSentence(error: unknown, host: string, fallback: string): string {
  const tag =
    typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "";
  if (tag === "EnvironmentAuthorizationError")
    return `This client may not do that on ${host}. Pair it again there with more access.`;
  const message = errorDisplayMessage(error);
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
