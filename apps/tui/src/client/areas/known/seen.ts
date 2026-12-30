/** What this client remembers of the hosts of `ssh`. */
// oxlint-disable effecttsgo/node-builtin-import -- a small file of this client
import * as NodePath from "node:path";
import * as Atom from "effect/reactivity/Atom";
import { readText, writeText } from "../../files.ts";

/** Machines behind the names of `ssh`, as they were found. Without it a machine would still stand in the list after it was
 * connected at an address that `ssh` does not know. */
export function createSeen(folder: string) {
  const path = NodePath.join(folder, "ssh-machines.json");
  const read = (): Readonly<Record<string, string>> => {
    try {
      const all: unknown = JSON.parse(readText(path) ?? "{}");
      return typeof all === "object" && all !== null ? (all as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const atom = Atom.make(read()).pipe(Atom.keepAlive);
  return {
    atom,
    with: (host: string, environmentId: string) => {
      const all = { ...read(), [host]: environmentId };
      try {
        writeText(path, JSON.stringify(all));
      } catch {
        // Only a row too many the next time.
      }
      return all;
    },
  };
}
