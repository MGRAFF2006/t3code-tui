/** Machines whose T3 Code was set up anew: a new one answers at their address, and the access from before is worth nothing. */
import {
  type ConnectionCatalogEntry,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";

/** T3 says it only in a sentence, and the way over SSH in one of ours (ssh-gateway.ts). Their kind of failure is that of every wrong setting. */
const SAID =
  /now runs a different T3 Code install(?: \(([^\s,]+), not )?|^That host reaches .*, a different machine(?: \(([^)]+)\))?/u;
type Failure = { readonly reason: string; readonly message: string } | null | undefined;
const saidIn = (failure: Failure) =>
  failure?.reason === "configuration" ? SAID.exec(failure.message) : null;

export const isReplacement = (failure: Failure): boolean => saidIn(failure) !== null;
/** The id of what answers there now. */
export const successorIn = (failure: Failure): string | null => {
  const [, atAddress, overSsh] = saidIn(failure) ?? [];
  return atAddress ?? overSsh ?? null;
};

export interface Entry {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** Addresses with their ports, and what `ssh` calls it. */
  readonly addresses: ReadonlyArray<string>;
  readonly connected: boolean;
  /** The id of another T3 Code that answered in its place. */
  readonly replacedBy: string | null;
}

/**
 * Those that stand once more in the list, as the machine they are now. `entries` in the order they were added. The same
 * name alone is not enough, because many machines are called `ubuntu`, and neither is the address, which another one can have got.
 */
export function outlived(
  entries: ReadonlyArray<Entry>,
  /** The id a machine has now for the one it had, where this client was led there itself. Then its name says nothing. */
  renewed: Readonly<Record<string, string>> = {},
): ReadonlySet<EnvironmentId> {
  const isSuccessor = (old: Entry, at: number) => (next: Entry, index: number) => {
    if (renewed[old.environmentId] === next.environmentId) return true;
    if (index === at || old.label.toLowerCase() !== next.label.toLowerCase()) return false;
    const isSamePlace = old.addresses.some((address) => next.addresses.includes(address));
    if (old.replacedBy === next.environmentId) return true;
    return isSamePlace && (next.connected || index > at);
  };
  return new Set(
    entries
      .filter((old, at) => !old.connected && entries.some(isSuccessor(old, at)))
      .map(({ environmentId }) => environmentId),
  );
}

export const placesOf = (entry: ConnectionCatalogEntry): ReadonlyArray<string> =>
  connectionRoutes(entry).flatMap((route) => {
    const saved = Option.getOrNull(route.profile);
    if (saved?._tag === "SshConnectionProfile")
      return [`ssh:${saved.target.alias}:${saved.target.port ?? ""}`];
    const url = routeHttpBaseUrl(route);
    return url === null ? [] : [new URL(url).origin];
  });
