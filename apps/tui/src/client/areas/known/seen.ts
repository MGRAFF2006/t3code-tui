/** What this client remembers of the hosts of `ssh`, and of machines that were set up anew. */
// oxlint-disable effecttsgo/node-builtin-import -- a small file of this client
import * as NodePath from "node:path";
import * as Atom from "effect/reactivity/Atom";
import { textRecord } from "../../files.ts";

/** Machines behind the names of `ssh`, as they were found. Without it a machine would still stand in the list after it was
 * connected at an address that `ssh` does not know. */
export const createSeen = (folder: string) => remembered(folder, "ssh-machines.json");
/** The id a machine has now for the one it had. Another T3 can go on knowing it by the old one. */
export const createRenewed = (folder: string) => remembered(folder, "machines-anew.json");

function remembered(folder: string, name: string) {
  const file = textRecord(NodePath.join(folder, name));
  return {
    atom: Atom.make(file.all()).pipe(Atom.keepAlive),
    with: (key: string, environmentId: string): Readonly<Record<string, string>> => {
      try {
        file.set(key, environmentId);
      } catch {
        // Only a row too many the next time.
      }
      return { ...file.all(), [key]: environmentId };
    },
  };
}
