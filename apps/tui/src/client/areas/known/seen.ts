/** What this client remembers of the hosts of `ssh`. */
// oxlint-disable effecttsgo/node-builtin-import -- a small file of this client
import * as NodePath from "node:path";
import * as Atom from "effect/reactivity/Atom";
import { textRecord } from "../../files.ts";

/** Machines behind the names of `ssh`, as they were found. Without it a machine would still stand in the list after it was
 * connected at an address that `ssh` does not know. */
export function createSeen(folder: string) {
  const file = textRecord(NodePath.join(folder, "ssh-machines.json"));
  return {
    atom: Atom.make(file.all()).pipe(Atom.keepAlive),
    with: (host: string, environmentId: string): Readonly<Record<string, string>> => {
      try {
        file.set(host, environmentId);
      } catch {
        // Only a row too many the next time.
      }
      return { ...file.all(), [host]: environmentId };
    },
  };
}
