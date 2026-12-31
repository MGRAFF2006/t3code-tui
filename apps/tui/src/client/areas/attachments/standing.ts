/** Where the files of a draft stand in its text. */
import type { Attachment } from "../../types.ts";

/** The same list when nothing moved. */
export function standing(
  files: ReadonlyArray<Attachment>,
  places: ReadonlyMap<string, number>,
): ReadonlyArray<Attachment> {
  const isSame = files.every(({ id, at }) => !places.has(id) || places.get(id) === at);
  return isSame
    ? files
    : files.map((file) => (places.has(file.id) ? { ...file, at: places.get(file.id)! } : file));
}
