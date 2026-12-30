/** What it means when a known machine cannot be connected, in one sentence for each case that T3 tells apart. */
import {
  type ConnectionCatalogEntry,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import type { PeerLinkClientPairingResult } from "@t3tools/contracts/peerLink";
import * as Option from "effect/Option";
import { errorSentence } from "../../errors.ts";
import type { SetupFailure, SetupFailureKind } from "./types.ts";

/** Who answers at an address. */
export interface Answer {
  readonly environmentId: string;
  readonly label: string;
  readonly protocol: number;
}

export const versions = (
  name: string,
  { protocol }: Answer,
): Pick<SetupFailure, "kind" | "text" | "older"> | null =>
  protocol === ORCHESTRATION_PROTOCOL_VERSION
    ? null
    : protocol < ORCHESTRATION_PROTOCOL_VERSION
      ? {
          kind: "versions",
          text: `T3 Code on ${name} is too old for this program. Update it there with \`t3 update\`.`,
          older: "there",
        }
      : {
          kind: "versions",
          text: `T3 Code on ${name} is newer than this program. Update this one with \`t3-tui update\`.`,
          older: "here",
        };

export function whyNoPairing(
  result: Parameters<typeof isAtomCommandInterrupted>[0],
  through: string,
  name: string,
): { readonly kind: SetupFailureKind; readonly text: string } {
  if (isAtomCommandInterrupted(result))
    return { kind: "other", text: `${through} is not connected any more.` };
  const error: unknown = squashAtomCommandFailure(result as never);
  const reason =
    typeof error === "object" && error !== null && "reason" in error ? error.reason : null;
  if (reason === "unknown_link" || reason === "expired")
    return { kind: "not linked", text: `${through} is not linked to ${name} any more.` };
  if (reason === "disabled")
    return { kind: "refused", text: `${through} may not use its links to other machines.` };
  if (reason === "unreachable")
    return { kind: "out of its reach", text: `${through} does not reach ${name} now.` };
  return {
    kind: "other",
    text: errorSentence(error, through, `${through} could not get access to ${name}.`),
  };
}

export const whyUnsupported = (
  reason: Extract<PeerLinkClientPairingResult, { type: "unsupported" }>["reason"],
  through: string,
  name: string,
): readonly [SetupFailureKind, string] => {
  switch (reason) {
    case "link_access":
      return [
        "narrow link",
        `The link from ${through} to ${name} is too narrow to give access to others.`,
      ];
    case "version":
      return ["old there", `T3 Code on ${name} is too old to give access this way.`];
    case "refused":
      return ["refused", `${name} does not let other machines give access.`];
    case "unreachable":
      return ["out of its reach", `${through} does not reach ${name} now.`];
  }
};

export function addressesOf(entry: ConnectionCatalogEntry): ReadonlyArray<string> {
  return connectionRoutes(entry).flatMap((route) => {
    const url = routeHttpBaseUrl(route);
    // The end of a tunnel is an address of this computer.
    return url === null || /^(?:127\.|localhost$|\[::1\]$)/u.test(new URL(url).hostname)
      ? []
      : [new URL(url).origin];
  });
}
export function hostsOf(entry: ConnectionCatalogEntry): ReadonlyArray<string> {
  return [
    ...addressesOf(entry).map((url) => new URL(url).hostname.replace(/^\[|\]$/gu, "")),
    ...connectionRoutes(entry).flatMap(({ profile }) => {
      const saved = Option.getOrNull(profile);
      return saved?._tag === "SshConnectionProfile"
        ? [saved.target.alias, saved.target.hostname]
        : [];
    }),
  ];
}
