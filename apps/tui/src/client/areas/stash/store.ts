import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createSignal } from "../../signal.ts";
import type { Store } from "../../store.ts";
import type { Attachment, Signal } from "../../types.ts";
import type { Stashed } from "./types.ts";

export interface StoredStash extends Signal<ReadonlyArray<Stashed>> {
  /** These two run inside the transaction of the caller. */
  readonly put: (entry: Stashed) => void;
  /** null when another client was faster. */
  readonly take: (id: string) => Stashed | null;
}

const entryOf = (row: Record<string, unknown>): Stashed => ({
  id: String(row.id),
  environmentId: String(row.environment_id) as EnvironmentId,
  text: String(row.text),
  attachments: JSON.parse(String(row.attachments)) as ReadonlyArray<Attachment>,
  at: Number(row.at),
});

export function storedStash({ database, revision }: Store): StoredStash {
  const all = database.prepare("SELECT * FROM stash ORDER BY at DESC, id");
  const insert = database.prepare(
    "INSERT INTO stash (id, environment_id, text, attachments, at) VALUES (?, ?, ?, ?, ?)",
  );
  const remove = database.prepare("DELETE FROM stash WHERE id = ? RETURNING *");
  const entries = createSignal<ReadonlyArray<Stashed>>(all.all().map(entryOf));
  revision.subscribe(() => {
    const rows = all.all().map(entryOf);
    const now = entries.get();
    if (rows.length !== now.length || rows.some(({ id }, index) => id !== now[index]!.id))
      entries.set(rows);
  });
  return {
    get: entries.get,
    subscribe: entries.subscribe,
    put: ({ id, environmentId, text, attachments, at }) =>
      void insert.run(id, environmentId, text, JSON.stringify(attachments), at),
    take: (id) => {
      const row = remove.get(id);
      return row === undefined ? null : entryOf(row);
    },
  };
}
