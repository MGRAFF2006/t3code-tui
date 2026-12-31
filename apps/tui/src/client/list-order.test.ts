// oxlint-disable effecttsgo/global-date -- shells hold plain ISO times
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  getThreadListOrderedSection,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { createThreadMovePlanner } from "@t3tools/client-runtime/state/thread-order";
import { expect, it } from "vite-plus/test";
import { changedAt, observeReturns, withPlaces } from "./list-order.ts";

const NOW = "2026-12-31T10:00:00.000Z";
const ago = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();
/** `turn`: minutes since its last turn began and ended. */
const thread = (id: string, created: number, turn: number, more: object = {}) =>
  ({
    environmentId: "home",
    id,
    title: id,
    projectId: "p",
    createdAt: ago(created),
    updatedAt: ago(0),
    archivedAt: null,
    deletedAt: null,
    pinnedAt: null,
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    lineage: { parentThreadId: null, relationshipToParent: null },
    runtime: null,
    latestUserMessageAt: ago(turn),
    latestRun: { runId: id, status: "completed", requestedAt: ago(turn), completedAt: ago(turn) },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    source: {},
    ...more,
  }) as unknown as EnvironmentThreadShell;

const listed = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  partitionThreadList({ threads, now: NOW, ...observeReturns(threads) }).activeThreads;

it("the last change stands first, however old the thread is, and the shown times follow the order", () => {
  const order = listed([
    thread("new", 14, 13),
    thread("old", 5_000, 6, { hasPendingApprovals: true }),
    thread("middle", 100, 3),
  ]);
  expect(order.map(({ id }) => id)).toEqual(["middle", "old", "new"]);
  const times = order.map(changedAt);
  expect(times).toEqual(times.toSorted((a, b) => b - a));
});

it("a move by hand starts from that order and holds until the next change", () => {
  const threads = [thread("a", 30, 1), thread("b", 20, 2), thread("c", 10, 3)];
  const places = withPlaces((observeReturns(threads), threads));
  const ordered = getThreadListOrderedSection({ threads: places, section: "active", now: NOW });
  expect(ordered.map(({ id }) => id)).toEqual(["a", "b", "c"]);
  const moved = createThreadMovePlanner({
    allThreads: places,
    ordered,
    section: "active",
    reorderableEnvironmentIds: new Set([threads[0]!.environmentId]),
  })("home:c", "up");
  expect(moved?.map(({ id }) => id)).toEqual(["home:c"]);
  const after = threads.map((each) =>
    each.id === "c"
      ? ({ ...each, activeOrderKey: moved![0]!.orderKey, activeOrderAt: NOW } as typeof each)
      : each,
  );
  expect(listed(after).map(({ id }) => id)).toEqual(["a", "c", "b"]);
});
