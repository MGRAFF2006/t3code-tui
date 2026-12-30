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
  type ThreadFeedActivity,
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
  /** Labs of T3's apps: updates in the background that a newer answer replaced go into the fold of their turn. */
  readonly foldUpdates: (on: boolean) => void;
  /** Returns the work the server left out of a fold that was just opened. */
  readonly toggle: (id: string) => ReadonlyArray<string>;
  readonly groupTime: (groupId: string) => GroupTime | null;
}

/** How a call ended. Claude reports one the person declined as failed, and marks that it never ran. */
export const callState = ({
  lifecycleStatus,
  projectedItem: { item },
}: Pick<ThreadFeedActivity, "lifecycleStatus" | "projectedItem">) =>
  lifecycleStatus === "failed" &&
  "toolNonExecutionKind" in item &&
  item.toolNonExecutionKind !== undefined
    ? "declined"
    : lifecycleStatus;

/** Thoughts, notices and requests are in a group too and can be stopped, but they are not calls. */
const CALLS: ReadonlySet<string> = new Set([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
]);

/** What T3's line for a closed group does not say. */
export interface GroupTime {
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly declined: number;
  readonly stopped: number;
}

export function createFeed(): Feed {
  const cache = createThreadFeedCache();
  let folds = INITIAL_RUN_FOLDS;
  let groups: ReadonlySet<string> = new Set();
  let latest: ReturnType<typeof deriveThreadActivityRun> = null;
  let shown: ReadonlyArray<ThreadFeedEntry> = [];
  let source: FeedSource | null = null;
  let foldBackgroundUpdates = false;
  /** Times never change once a group is finished, and its start not even before. */
  const times = new Map<string, GroupTime>();

  const present = (
    { projection, hasEarlier }: FeedSource,
    openGroups: ReadonlySet<string>,
    withCache?: typeof cache,
  ) => {
    const runlessSince = deriveRunlessWorkStartedAt(projection);
    return deriveThreadFeedPresentation(
      buildThreadFeed(projection.visibleTurnItems, {
        attempts: projection.attempts,
        nodes: projection.nodes,
        cache,
      }),
      latest,
      folds.expandedRunIds,
      openGroups,
      resolveThreadWorkingStartedAt({
        latestRun: latest,
        runtime: deriveThreadRuntime(projection),
      }) ?? runlessSince,
      runlessSince !== null,
      withCache,
      {
        toolCallVisibility: "showAll",
        foldBackgroundUpdates,
        revealedMessageId: null,
        cutOffRun: cutOffRun(
          hasEarlier ? projection.visibleTurnItems[0]?.item : undefined,
          projection.runs,
        ),
        hasSubagents: projection.subagents.length > 0,
      },
    );
  };
  return {
    build: (current) => {
      source = current;
      const { projection, providers } = current;
      const run = deriveThreadActivityRun(projection, providers);
      if (latest !== null && run !== null) folds = runFoldsAfterLatestRunChange(folds, latest, run);
      latest = run;
      const next = present(current, groups, cache);
      const known = new Map(shown.map((entry) => [entry.id, entry]));
      const rows = next.map((entry) => {
        const previous = known.get(entry.id);
        return previous !== undefined && sameEntry(previous, entry) ? previous : entry;
      });
      if (rows.length !== shown.length || rows.some((entry, index) => entry !== shown[index]))
        shown = rows;
      return shown;
    },
    groupTime: (groupId) => {
      const isLive = (id: string) =>
        shown.some((entry) => entry.type === "work-toggle" && entry.groupId === id && entry.live);
      const known = times.get(groupId);
      if (source === null || (known !== undefined && (known.endedAt !== null || isLive(groupId))))
        return known ?? null;
      // A closed group does not name its calls, so every group is opened once on the side.
      const all = new Set(
        shown.flatMap((entry) => (entry.type === "work-toggle" ? [entry.groupId] : [])),
      );
      for (const entry of present(source, all)) {
        if (entry.type !== "activity-group" || !entry.id.startsWith("work-details:")) continue;
        const id = entry.id.slice("work-details:".length);
        const items = entry.activities.map((activity) => activity.projectedItem.item);
        const endedAs = (state: "declined" | "stopped") =>
          entry.activities.filter(
            (activity) =>
              callState(activity) === state && CALLS.has(activity.projectedItem.item.type),
          ).length;
        times.set(id, {
          declined: isLive(id) ? 0 : endedAs("declined"),
          stopped: isLive(id) ? 0 : endedAs("stopped"),
          startedAt: Math.min(
            ...items.map((item) => (item.startedAt ?? item.updatedAt).epochMilliseconds),
          ),
          endedAt:
            isLive(id) || items.some((item) => item.status === "running")
              ? null
              : Math.max(
                  ...items.map((item) => (item.completedAt ?? item.updatedAt).epochMilliseconds),
                ),
        });
      }
      return times.get(groupId) ?? null;
    },
    foldUpdates: (on) => {
      foldBackgroundUpdates = on;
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
