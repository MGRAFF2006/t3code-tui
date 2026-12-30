/**
 * What a machine's threads did last still counts for a few seconds after its connection broke. Most breaks are over by
 * then, and a list where every row changes twice helps nobody.
 */
import type { Host, Overview, ThreadRow } from "../../client/types.ts";

export const STEADY_MS = 5_000;

const GONE: ReadonlySet<ThreadRow["status"]> = new Set(["connecting", "reconnecting", "offline"]);
const isLost = ({ phase }: Host) =>
  phase === "reconnecting" || phase === "offline" || phase === "blocked";

/** The machines that are away for longer than a moment, for each overview that was handed out. */
const away = new WeakMap<Overview, ReadonlySet<string>>();

/** A machine that does not answer. What its threads did last may no longer be true. */
export const isAway = (overview: Overview, row: ThreadRow): boolean => {
  const known = away.get(overview);
  if (known) return known.has(row.ref.environmentId);
  const host = overview.hosts.find((each) => each.environmentId === row.ref.environmentId);
  return host !== undefined && isLost(host);
};

export interface Steady {
  readonly get: () => Overview;
}

export function createSteady(input: {
  readonly source: () => Overview;
  readonly now: () => number;
  /** Asks for another look when a break has lasted too long. */
  readonly later: (milliseconds: number) => void;
}): Steady {
  const { source, now, later } = input;
  const started = now();
  const lostAt = new Map<string, number>();
  const statuses = new Map<string, ThreadRow["status"]>();
  const replaced = new WeakMap<ThreadRow, ThreadRow>();
  let kept: { readonly from: Overview; readonly by: string; readonly overview: Overview } | null =
    null;

  return {
    get: () => {
      const from = source();
      const at = now();
      const gone = new Set<string>();
      for (const host of from.hosts) {
        const id = host.environmentId;
        if (!isLost(host)) {
          lostAt.delete(id);
          continue;
        }
        if (!lostAt.has(id)) {
          // A machine that was last seen long ago is no short break.
          const since = host.lastContact ?? at;
          const begun = at - started < STEADY_MS ? at : since;
          lostAt.set(id, begun);
          later(Math.max(0, begun + STEADY_MS - at));
        }
        if (at - lostAt.get(id)! >= STEADY_MS) gone.add(id);
      }
      const by = [...gone].join(" ");
      if (kept?.from === from && kept.by === by) return kept.overview;
      const threads = from.threads.map((row) => {
        if (!GONE.has(row.status)) {
          statuses.set(row.key, row.status);
          return row;
        }
        if (gone.has(row.ref.environmentId)) return row;
        const before = replaced.get(row) ?? { ...row, status: statuses.get(row.key) ?? "ready" };
        replaced.set(row, before);
        return before;
      });
      const overview = { ...from, threads };
      away.set(overview, gone);
      kept = { from, by, overview };
      return overview;
    },
  };
}
