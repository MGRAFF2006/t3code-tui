/** T3's shared feed with the folds of one open thread. Pure: no connection, no clock. */
import "./i18n.ts";
import { cutOffRun } from "@t3tools/client-runtime/state/thread-history-merge";
import { resolveThreadWorkingStartedAt } from "@t3tools/client-runtime/state/models";
import {
  deriveRunlessWorkStartedAt,
  deriveThreadActivityRun,
  deriveThreadRuntime,
} from "@t3tools/client-runtime/state/thread-execution";
import {
  INITIAL_RUN_FOLDS,
  runFoldsAfterLatestRunChange,
  toggleRunFold,
} from "@t3tools/client-runtime/work-log/run-folds";
import {
  buildThreadFeed,
  createThreadFeedCache,
  deriveThreadFeedPresentation,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";

type Providers = Parameters<typeof deriveThreadActivityRun>[1];

export interface FeedSource {
  readonly projection: OrchestrationV2ThreadProjection;
  readonly hasEarlier: boolean;
  readonly providers?: Providers;
}

export interface Feed {
  /** Unchanged entries keep their identity between calls. */
  readonly build: (source: FeedSource) => ReadonlyArray<ThreadFeedEntry>;
  /** Returns the work the server left out of a fold that was just opened. */
  readonly toggle: (id: string) => ReadonlyArray<string>;
}

export function createFeed(): Feed {
  const cache = createThreadFeedCache();
  let folds = INITIAL_RUN_FOLDS;
  let groups: ReadonlySet<string> = new Set();
  let latest: ReturnType<typeof deriveThreadActivityRun> = null;
  let shown: ReadonlyArray<ThreadFeedEntry> = [];
  return {
    build: ({ projection, hasEarlier, providers }) => {
      const run = deriveThreadActivityRun(projection, providers);
      if (latest !== null && run !== null) folds = runFoldsAfterLatestRunChange(folds, latest, run);
      latest = run;
      const runlessSince = deriveRunlessWorkStartedAt(projection);
      const next = deriveThreadFeedPresentation(
        buildThreadFeed(projection.visibleTurnItems, {
          attempts: projection.attempts,
          nodes: projection.nodes,
          cache,
        }),
        run,
        folds.expandedRunIds,
        groups,
        resolveThreadWorkingStartedAt({
          latestRun: run,
          runtime: deriveThreadRuntime(projection),
        }) ?? runlessSince,
        runlessSince !== null,
        cache,
        {
          toolCallVisibility: "showAll",
          revealedMessageId: null,
          cutOffRun: cutOffRun(
            hasEarlier ? projection.visibleTurnItems[0]?.item : undefined,
            projection.runs,
          ),
          hasSubagents: projection.subagents.length > 0,
        },
      );
      const known = new Map(shown.map((entry) => [entry.id, entry]));
      const rows = next.map((entry) => {
        const previous = known.get(entry.id);
        return previous !== undefined && sameEntry(previous, entry) ? previous : entry;
      });
      if (rows.length !== shown.length || rows.some((entry, index) => entry !== shown[index]))
        shown = rows;
      return shown;
    },
    toggle: (id) => {
      const fold = shown.find((entry) => entry.type === "run-fold" && entry.id === id);
      if (fold?.type === "run-fold") {
        const opening = !folds.expandedRunIds.has(fold.runId);
        folds = toggleRunFold(folds, fold.runId);
        return opening ? (fold.deferredWorkItemIds ?? []) : [];
      }
      const next = new Set(groups);
      if (!next.delete(id)) next.add(id);
      groups = next;
      return [];
    },
  };
}

/** One level deep: nested records of a feed entry are cached per item by the shared builder. */
function sameEntry(left: ThreadFeedEntry, right: ThreadFeedEntry): boolean {
  if (left === right) return true;
  const a = left as unknown as Record<string, unknown>;
  const b = right as unknown as Record<string, unknown>;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const x = a[key];
      const y = b[key];
      if (Array.isArray(x) && Array.isArray(y))
        return x.length === y.length && x.every((item, index) => item === y[index]);
      return Object.is(x, y);
    })
  );
}
