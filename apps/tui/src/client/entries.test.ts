import { expect, it } from "@effect/vitest";
import { EnvironmentId, type RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadFeedEntry } from "@t3tools/client-runtime/work-log/thread-feed";
import { createEntries, type EntrySource } from "./entries.ts";
import { fakeEntries } from "./fake-data.ts";
import { createFeed } from "./feed.ts";

const source = (rows: ReadonlyArray<ThreadFeedEntry>): EntrySource => ({
  rows,
  groupTime: () => null,
  answers: new Map(),
  liveRuns: new Set(),
  setup: null,
  tasks: null,
  changes: [],
  queued: [],
  unconfirmed: [],
});
const other = (type: string): ThreadFeedEntry =>
  ({ type, id: type, createdAt: "2026-12-29T20:00:00.000Z", runId: null }) as never;

it("shows what it cannot draw as something to open in the browser", () => {
  const { build } = createEntries(EnvironmentId.make("env"), 0);
  expect(build(source([other("home-widget"), other("from-next-year")]))).toMatchObject([
    { kind: "elsewhere", what: "home-widget", label: "a widget" },
    { kind: "elsewhere", what: "from-next-year", label: "from-next-year" },
  ]);
});

it("gives an entry a new revision when it changed and only then", () => {
  const { thread } = fakeEntries().find((entry) => entry.row.status === "working")!;
  const feed = createFeed();
  const { build } = createEntries(EnvironmentId.make("env"), 0);
  const show = () =>
    build(source(feed.build({ projection: thread.projection, hasEarlier: false })));
  thread.stream("A", false);
  const before = show();
  thread.stream("B", false);
  const after = show();
  const changed = after.filter((entry, index) => entry !== before[index]);
  expect(changed).toMatchObject([{ kind: "message", text: "AB", streaming: true }]);
  const old = before.find((entry) => entry.key === changed[0]!.key)!;
  expect(changed[0]!.revision).toBeGreaterThan(old.revision);
  expect(show()).toBe(after);
});

it("gives an entry a new revision when only its details changed", () => {
  const { thread } = fakeEntries().find((entry) => entry.row.status === "working")!;
  thread.command("npm test", "3 passed");
  const { build } = createEntries(EnvironmentId.make("env"), 0);
  const show = (output: string) => {
    const visibleTurnItems = thread.projection.visibleTurnItems.map((row) =>
      row.item.type === "command_execution" && row.item.input === "npm test"
        ? { ...row, item: { ...row.item, output } }
        : row,
    );
    const feed = createFeed();
    const read = () =>
      feed.build({ projection: { ...thread.projection, visibleTurnItems }, hasEarlier: false });
    for (const row of read()) if (row.type === "work-toggle") feed.toggle(row.groupId);
    return build(source(read())).findLast((entry) => entry.kind === "tool")!;
  };
  const first = show("3 passed");
  expect(show("3 passed")).toBe(first);
  expect(show("4 passed").revision).toBeGreaterThan(first.revision);
});

it("puts the changes of a turn behind its last entry", () => {
  const { thread } = fakeEntries().find((entry) => entry.row.title.startsWith("Move member"))!;
  const feed = createFeed();
  const rows = feed.build({ projection: thread.projection, hasEarlier: false });
  const entries = createEntries(EnvironmentId.make("env"), 0).build({
    ...source(rows),
    changes: [...thread.changes, { ...thread.changes[0]!, runId: "not loaded" as RunId }],
  });
  const at = entries.findIndex((entry) => entry.kind === "changes");
  expect(entries.filter((entry) => entry.kind === "changes")).toHaveLength(1);
  expect(entries[at - 1]!.runId).toBe(entries[at]!.runId);
  expect(entries[at + 1]).toMatchObject({ kind: "message", from: "you" });
});

it("says of a call that never ran whether it was declined or stopped, for every agent", () => {
  const { thread } = fakeEntries().find((entry) => entry.row.status === "working")!;
  thread.say("Now the commands.").think("In which order?");
  for (const name of ["ran", "declined", "rejected", "stopped"]) thread.command(`npm ${name}`, "");
  thread.finish("interrupted");
  const ended = {
    declined: { status: "interrupted", toolNonExecutionKind: "declined" },
    rejected: { status: "failed", toolNonExecutionKind: "user-rejected" },
    stopped: { status: "interrupted" },
  } as const;
  const projection = {
    ...thread.projection,
    visibleTurnItems: thread.projection.visibleTurnItems.map((row) => {
      const { item } = row;
      if (item.type === "reasoning") return { ...row, item: { ...item, ...ended.stopped } };
      const name = item.type === "command_execution" ? item.input.replace("npm ", "") : "";
      return name in ended
        ? { ...row, item: { ...item, ...ended[name as keyof typeof ended] } as typeof item }
        : row;
    }),
  };
  const feed = createFeed();
  const show = () => feed.build({ projection, hasEarlier: false });
  for (const row of show()) if (row.type === "run-fold" && !row.expanded) feed.toggle(row.id);
  const calls = createEntries(EnvironmentId.make("env"), 0)
    .build({ ...source(show()), groupTime: feed.groupTime })
    .flatMap((entry) => (entry.kind === "tool" ? [entry.state] : []));
  expect(calls.slice(-3)).toEqual(["declined", "declined", "stopped"]);
});
