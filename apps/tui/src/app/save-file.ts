/**
 * The one way a file gets onto the disk of the person. Something else may write into the same folder meanwhile, or have laid a
 * link there, so the file is made under a name nobody can guess and takes its place in one step. Only the person can read it.
 */
// oxlint-disable effecttsgo/node-builtin-import -- plain files, outside of any Effect runtime
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { COMMAND } from "../name.ts";

export type Content = Uint8Array | AsyncIterable<Uint8Array>;

const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error ? String(error.code) : "";
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EMLINK", "EXDEV", "EINVAL"]);

/** Whether something has this name, also a link that leads nowhere. */
export const isTaken = (path: string): Promise<boolean> =>
  NodeFSP.lstat(path).then(
    () => true,
    () => false,
  );

/** False when the name is taken. Neither follows a link there nor replaces anything. */
async function place(from: string, to: string): Promise<boolean> {
  try {
    await NodeFSP.link(from, to);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    if (!NO_LINKS.has(codeOf(error))) throw error;
  }
  // Some disks, such as those of cameras, know no second name for a file.
  try {
    await NodeFSP.copyFile(from, to, NodeFSP.constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  }
}

async function staged<A>(
  to: string,
  content: Content,
  use: (from: string) => Promise<A>,
): Promise<A> {
  const from = NodePath.join(NodePath.dirname(to), `.${COMMAND}-${NodeCrypto.randomUUID()}`);
  // "wx": made here and now, or not at all.
  const file = await NodeFSP.open(from, "wx", 0o600);
  try {
    try {
      if (content instanceof Uint8Array) await file.writeFile(content);
      else for await (const part of content) await file.write(part);
    } finally {
      await file.close();
    }
    return await use(from);
  } finally {
    await NodeFSP.rm(from, { force: true });
  }
}

/**
 * Saves under exactly this name. `replace` only after the person said yes; a link there is replaced itself, not what it
 * leads to. False: the name was taken meanwhile and nothing was written.
 */
export const saveFile = (
  to: string,
  content: Content,
  { replace }: { readonly replace: boolean },
): Promise<boolean> =>
  staged(to, content, async (from) => {
    if (!replace) return place(from, to);
    await NodeFSP.rename(from, to);
    return true;
  });

/** Saves under this name or the next free one, `foto (2).png`, and says which. */
export const saveNew = (wanted: string, content: Content): Promise<string> =>
  staged(wanted, content, async (from) => {
    const { dir, name, ext } = NodePath.parse(wanted);
    for (let number = 1; ; number += 1) {
      const to = number === 1 ? wanted : NodePath.join(dir, `${name} (${number})${ext}`);
      if (await place(from, to)) return to;
    }
  });
