/** The thread list: full screen in a small terminal, at the side in a wide one. */
import { type ColumnSpec, drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markable,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
  showFrom,
  visibleRows,
} from "../../ui/blocks/list.ts";
import { createLine, lineAgain, type LineState, lineText } from "../../ui/blocks/line.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { insert } from "../../ui/editor/paste.ts";
import { place as placeCursor } from "../../ui/editor/state.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { ThreadGroupMark } from "../../client/areas/manage/types.ts";
import type { Host, ThreadRow } from "../../client/types.ts";
import { withPieces } from "../conversation/pieces.ts";
import { TAB_WRITES } from "../conversation/status.ts";
import { count } from "../format.ts";
import type { App, Page } from "../types.ts";
import { knownIn, missing, needsAccess, noteWork } from "../connect/known.ts";
import { connecting, stopConnecting } from "../connect/setup.ts";
import { awaited, isWaiting, silence, watchSilence } from "../connect/silent.ts";
import { createArrival } from "./arrival.ts";
import {
  aboutFirst,
  asksForWork,
  enterFirst,
  firstItems,
  firstMark,
  isEmpty,
  isFirstRow,
} from "./first.ts";
import { createHold } from "./hold.ts";
import { isWorking, place, type Placed, WORKING } from "./working.ts";
import { isAway } from "./steady.ts";
import {
  aboutThread,
  foldBefore,
  groupKey,
  isKeptOpen,
  matches,
  OLDER,
  SETTLED,
  SNOOZED,
  threadColumns,
  threadItems,
} from "./rows.ts";

/** So many rows of an opened part come into sight with it. */
const OPENED_ROWS = 5;
/** Cells for the name of a machine beside the title. */
const NAME = 20;
const needWords = (threads: number) => `${threads} ${threads === 1 ? "needs" : "need"} you`;
const CLOSED = "closed-groups";
const MOST_CLOSED = 100;
const EMPTY: Arranged = { body: [], pinned: [] };

export interface ThreadList extends Page {
  /** Only the threads these words are about. */
  readonly narrow: (words: string) => void;
  /** Threads one action is meant for together. */
  readonly ticked: () => ReadonlyArray<ThreadRow>;
  readonly tick: () => void;
  /** The group whose heading is marked, with its threads there. */
  readonly group: () => (ThreadGroupMark & { readonly rows: ReadonlyArray<ThreadRow> }) | null;
  readonly untick: (rows: ReadonlyArray<ThreadRow>) => void;
  readonly mark: (key: string) => void;
  /** The bar goes to a thread that was opened, at once: the next keys can come before the next frame. */
  readonly along: (key: string) => void;
  /** What Enter does with the marked row, in full. */
  readonly enters: () => string;
  /** Goes to a part that is usually closed, and opens it. */
  readonly show: (part: string) => void;
  readonly listed: () => ReadonlyArray<ThreadRow>;
}

function readClosed(app: App): ReadonlySet<string> {
  try {
    const keys: unknown = JSON.parse(app.kept.read(CLOSED) ?? "[]");
    return new Set(Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : []);
  } catch {
    return new Set();
  }
}

const MINUTE = 60_000;
const same = (before: ReadonlyArray<unknown> | null, now: ReadonlyArray<unknown>) =>
  before !== null && now.every((value, index) => value === before[index]);

const atEnd = (line: LineState) => placeCursor(line, line.document.text.length);

export function createThreadList(app: App): ThreadList {
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let ticks: ReadonlySet<string> = new Set();
  let filter: LineState | null = null;
  let typing = false;
  let open: ReadonlySet<string> = new Set();
  let closed: ReadonlySet<string> = readClosed(app);
  const arrival = createArrival(app);
  const hold = createHold(app);
  /** A part that was just opened. Its first rows come into sight. */
  let opened: string | null = null;
  let placed: Placed = { rest: [], working: [], hidden: [] };
  /** What the places and the rows were made from. */
  let placedFrom: ReadonlyArray<unknown> | null = null;
  let listFrom: ReadonlyArray<unknown> | null = null;
  /** Where "Working" is, when none of it is in sight. */
  let working: "above" | "below" | null = null;
  /** Something was looked for and the bar not moved since, so it stands on the best thread and never on a heading. */
  let best = false;
  /** The marked thread as it was in the last rows. */
  let seen: ThreadRow | null = null;
  let shape = { width: 80, small: false };
  let columns: ReadonlyArray<ColumnSpec> = [];

  watchSilence(app);
  const known = knownIn(app);
  known.subscribe(() => app.redraw("data"));
  const absent = () => missing(app, known.get().machines);
  /** Nothing is open, so the rows lead to where something may be. */
  const isFirst = () => query().trim() === "" && !typing && isEmpty(app);
  /** Those that are at least there. One that lost its access and has no threads here stands in a line of its own. */
  const present = () => {
    const names = new Set(absent().map(({ name }) => name));
    const { hosts, threads } = app.overview();
    return hosts.filter(
      ({ environmentId, label, phase }) =>
        phase === "connected" ||
        !names.has(label) ||
        threads.some(({ ref }) => ref.environmentId === environmentId),
    );
  };

  const query = () => (filter ? lineText(filter) : "");
  const marked = (): ThreadRow | null =>
    app.overview().threads.find((row) => row.key === state.mark) ?? null;
  const markedAway = () => {
    const row = marked();
    return row !== null && isAway(app.overview(), row);
  };
  const set = (next: ListState) => {
    // Whoever moves the mark does not want it back at the open thread.
    arrival.moved();
    best = false;
    state = next;
    app.redraw();
  };

  /** The machine is asked for settled threads. It says so itself only a moment later. */
  let asking = false;
  const loadOlder = () => {
    if (asking || app.client.older.get().loading) return;
    asking = true;
    app.redraw();
    void app
      .act(() => app.client.loadOlder())
      .finally(() => {
        asking = false;
        app.redraw("data");
      });
  };
  const olderNow = () => {
    const older = app.client.older.get();
    return asking ? { ...older, loading: true } : older;
  };

  const toggle = (key: string) => {
    arrival.follow();
    if (key === OLDER) {
      loadOlder();
      return;
    }
    if (key === SETTLED) {
      const isEmpty = !app.overview().threads.some(({ shelf }) => shelf === "settled");
      // Another Enter is meant for the list that has not come yet, not for closing it.
      if (isEmpty && open.has(key) && olderNow().loading) return;
      if (isEmpty && !open.has(key) && olderNow().count > 0) loadOlder();
    }
    if (isKeptOpen(key)) {
      const groups = new Set(closed);
      if (groups.delete(key)) opened = key;
      else groups.add(key);
      closed = groups;
      app.kept.write(CLOSED, JSON.stringify([...groups].slice(-MOST_CLOSED)));
      app.redraw();
      return;
    }
    const next = new Set(open);
    if (!next.delete(key)) {
      next.add(key);
      opened = key;
    }
    open = next;
    app.redraw();
  };
  /** The rows as they are now, with the bar on one of them. */
  const fit = () => {
    const overview = app.overview();
    const first = isFirst();
    const { width, small } = shape;
    const usual = threadColumns(overview, width, app.settings());
    // The last one says how a machine is known, whatever it is for threads.
    columns = first ? [...usual.slice(0, -1), {}] : usual;
    const held = hold.isOn();
    const look = app.settings();
    const origin = [overview, look, held];
    if (!same(placedFrom, origin)) {
      placedFrom = origin;
      placed = place(overview, look, held ? placed : null);
    }
    // It is done with: a thread that was just put away or taken back does not take the bar along.
    const now = marked();
    const isMoved =
      seen !== null && now !== null && seen.key === now.key && seen.shelf !== now.shelf;
    const order = isMoved ? markable(list).map(({ key }) => key) : [];
    const older = olderNow();
    const minute = Math.floor(app.clock.now() / MINUTE);
    const by = [
      placed,
      query(),
      open,
      older.count,
      older.loading,
      ticks,
      closed,
      width,
      minute,
      small,
    ];
    // Most frames move the bar or belong to another page. With thousands of threads the rows are the most work.
    if (first || !same(listFrom, by)) {
      listFrom = first ? null : by;
      list = arrange(
        [
          ...(first ? firstItems(app, known.get().machines, width, columns.length) : []),
          ...threadItems(overview, {
            placed,
            query: query(),
            open,
            older,
            ticked: ticks,
            closed,
            width,
            now: app.clock.now(),
            look,
          }),
        ],
        small,
      );
    }
    if (isMoved) {
      const at = order.indexOf(now.key);
      const there = new Set(markable(list).map(({ key }) => key));
      const next = [...order.slice(at + 1), ...order.slice(0, at).toReversed()].find((key) =>
        there.has(key),
      );
      if (next !== undefined) state = markKey(state, list, height, next);
    }
    state = reconcile(state, list, height);
    seen = marked();
    if (!best || query().trim() === "" || marked()) return;
    const row = list.body.find((item) => item?.kind === "row");
    if (row?.kind === "row") state = markKey(state, list, height, row.key);
  };
  const enter = () => {
    // Enter can come before the rows for the last letter were drawn.
    if (best) fit();
    const row = marked();
    typing = false;
    if (row) app.openThread(row.ref);
    else if (state.mark !== null && isFirstRow(state.mark))
      enterFirst(app, known.get().machines, state.mark);
    else if (state.mark !== null) toggle(state.mark);
    else silent()?.look();
  };
  /** Nothing is known here, and no machine that could tell more answers. */
  const silent = () => (isBare() ? silence(app) : null);
  const isBare = () => list.body.length + list.pinned.length === 0 && query().trim() === "";

  const machine = (): ReadonlyArray<Span> => {
    const hosts = present();
    // Those with a line of their own above the rows have said it.
    const named = new Set(
      absence(shape.width) === null ? [] : absent().map(({ name: own }) => own),
    );
    const lost = hosts.filter(({ phase, label }) => phase !== "connected" && !named.has(label));
    const name = (host: Host) => shorten(host.label, NAME);
    const first = lost[0];
    if (first?.phase === "connecting") return [quiet(`${name(first)} connecting`)];
    if (first)
      return [
        inked(
          lost.length === 1 && needsAccess(first)
            ? `${name(first)} needs ${first.signIn ? "a sign-in" : "new access"}`
            : lost.length > 1
              ? `${lost.length} machines ${lost.some(needsAccess) ? "not connected" : "offline"}`
              : `${name(first)} ${first.phase === "reconnecting" ? "reconnecting" : "offline"}`,
          "woke",
        ),
      ];
    return [];
  };

  /** Whose threads these are. */
  const machines = () => {
    const names = present().map(({ label }) => shorten(label, NAME));
    const short = count(names.length, "machine");
    if (names.length < 2) return { where: names[0] ?? "" };
    return names.length > 2
      ? { where: short }
      : { where: names.toSorted((a, b) => a.localeCompare(b)).join(", "), short };
  };

  /** `homelab-dev is not connected`, in a line above the rows that nobody has to pass. */
  const absence = (width: number) => {
    const all = absent();
    const [first, ...others] = all;
    const running = connecting(app).at(-1);
    if (!running && (!first || (isFirst() && asksForWork(app)))) return null;
    const name = shorten(first?.name ?? "", NAME);
    const seconds = running ? Math.floor((app.clock.now() - running.since) / 1_000) : 0;
    const words = running
      ? `${shorten(running.name, NAME)} is connecting, ${seconds}s`
      : others.length === 0
        ? `${name} ${first?.before ? "needs new access" : "is not connected"}`
        : `${name} and ${others.length} more ${all.every(({ before }) => before) ? "need new access" : "are not connected"}`;
    const key = running ? "Esc" : app.table.keyOf(app.table.find("connect.machine")!);
    const label = running ? " stops it" : others.length === 0 ? " connect it" : " connect";
    const cells =
      key === "" || width < words.length + label.length + 8 ? 0 : key.length + label.length;
    return { words, key, label, cells };
  };

  const nothingHere = (): string => {
    const { threads, hosts, problem, freshness } = app.overview();
    if (problem !== null) return problem;
    if (threads.length > 0) return "No thread matches.";
    if (hosts.length === 0 && app.working() !== null) return "One moment.";
    if (hosts.length === 0) return "No machine is connected yet. ^K “Connect” helps.";
    if (freshness === "cached") return `Connecting to ${awaited(app)!.label}`;
    return "No threads yet. ^N starts the first one.";
  };

  const markedGroup = () => {
    const key = state.mark;
    if (key === null || !key.startsWith("group:")) return null;
    const rows = app
      .overview()
      .threads.filter((row) => row.shelf === "active" && groupKey(row) === key);
    const group = rows[0]?.group;
    return group ? { ...group, rows } : null;
  };
  const ticked = () => app.overview().threads.filter(({ key }) => ticks.has(key));

  /** The parts in the order of the list, without the closed ones in the last row. */
  const parts = () => list.body.filter((item) => item?.kind === "fold" && !item.inner);
  /** Brings so many rows of a part into sight with its heading, not only the first one at the lower edge. */
  const withPart = (from: ListState, key: string, most: number): ListState => {
    const head = list.body.findIndex((item) => item?.kind === "fold" && item.key === key);
    if (head < 0) return from;
    const next = list.body.findIndex(
      (item, index) => index > head && item?.kind === "fold" && !item.inner,
    );
    const rows = (next < 0 ? list.body.length : next) - head - 1;
    return showFrom(from, list, height, head, Math.min(rows, most));
  };
  /** The first thread of the next part, or of this one. A closed part is marked itself. */
  const toPart = (by: 1 | -1, only?: string) => {
    hold.begin();
    const starts: Array<{ readonly key: string; readonly part: string }> = [];
    let part: string | null = "";
    for (const item of [...list.body, ...list.pinned]) {
      if (item === null) continue;
      if (item.kind === "row") {
        if (part !== null) starts.push({ key: item.key, part });
        part = null;
      } else if (item.kind === "fold" && item.inner) {
        if (!item.open && part !== null) {
          starts.push({ key: item.key, part });
          part = null;
        }
      } else {
        part = item.kind === "fold" ? item.key : "";
        if (item.kind === "fold" && !item.open) starts.push({ key: item.key, part });
      }
    }
    const order = markable(list).map(({ key }) => key);
    const at = order.indexOf(state.mark ?? "");
    const next = only
      ? starts.find((start) => start.part === only)
      : by > 0
        ? starts.find(({ key }) => order.indexOf(key) > at)
        : starts.findLast(({ key }) => order.indexOf(key) < at);
    if (!next) return;
    set(withPart(markKey(state, list, height, next.key), next.part, Infinity));
  };

  /** The closed part a thread is in. The bar on that heading is no other thread's. */
  const behind = (key: string): string | null => {
    const row = app.overview().threads.find((each) => each.key === key);
    if (!row) return null;
    if (row.shelf === "active") return foldBefore(row, app.settings(), placed, closed);
    const part = row.shelf === "snoozed" ? SNOOZED : SETTLED;
    return open.has(part) ? null : part;
  };

  const page: ThreadList = {
    ticked,
    group: markedGroup,
    tick: () => {
      const row = marked();
      const together = markedGroup();
      if (together) {
        ticks = new Set([...ticks, ...together.rows.map(({ key }) => key)]);
        app.redraw();
        return;
      }
      if (!row) return;
      const next = new Set(ticks);
      if (!next.delete(row.key)) next.add(row.key);
      ticks = next;
      // On to the next thread, over the headings between.
      const all = list.body.flatMap((item) => (item?.kind === "row" ? [item.key] : []));
      set(markKey(state, list, height, all[all.indexOf(row.key) + 1] ?? row.key));
    },
    untick: (rows) => {
      const gone = new Set(rows.map(({ key }) => key));
      ticks = new Set([...ticks].filter((key) => !gone.has(key)));
      app.redraw();
    },
    narrow: (words) => {
      filter = createLine({ text: words });
      typing = false;
      state = LIST_START;
      best = true;
      app.redraw();
    },
    listed: () => {
      fit();
      const rows = new Map(app.overview().threads.map((row) => [row.key, row]));
      return list.body.flatMap((item) => (item?.kind === "row" && rows.get(item.key)) || []);
    },
    mark: (key) => {
      arrival.want(key);
      // The person moved it, so it goes there at once.
      hold.end();
    },
    along: (key) => {
      fit();
      const at = behind(key) ?? key;
      const next = markKey(state, list, height, at);
      if (next.mark !== at) return;
      state = next;
      arrival.went();
    },
    enters: () => {
      const row = marked();
      if (row) return `opens “${row.title || "Untitled"}”`;
      return state.mark === null || isFirstRow(state.mark)
        ? "opens what is marked"
        : "opens or closes this part";
    },
    show: (part) => {
      if (!open.has(part)) toggle(part);
      fit();
      set(markKey(state, list, height, part));
    },
    key: "threads",
    title: () => ({ text: "Threads", ...machines(), always: true }),
    places: () => (ticked().length > 0 ? ["list:ticking", "list"] : ["list"]),
    hints: () =>
      app.overview().threads.length === 0 && !isFirstRow(state.mark)
        ? silent()
          ? [{ id: "page.enter", label: silent()!.enter }, "app.goOn", "app.new", "app.quit"]
          : ["app.new", "app.quit"]
        : typing
          ? [
              { id: "page.enter", label: "open" },
              { keys: "Tab", label: "keep the filter", run: () => page.moves?.other?.() },
              { keys: "↑↓", label: "move" },
              { id: "page.back", label: "clear" },
            ]
          : ticked().length > 0
            ? [
                "thread.tick",
                "thread.settle",
                "thread.snooze",
                "app.menu",
                { keys: "Esc", label: "none", run: () => app.back() },
              ]
            : isFirstRow(state.mark)
              ? [
                  "page.step",
                  { id: "page.enter", label: aboutFirst(state.mark!).enter },
                  "app.commands",
                  "app.quit",
                ]
              : [
                  "page.step",
                  "page.enter",
                  ...(markedAway() ? ["app.goOn"] : []),
                  "page.filter",
                  "thread.settle",
                  ...(absent().length > 0 ? ["connect.machine"] : []),
                  ...(parts().length > 2 ? [{ id: "page.jump", label: "part" }] : []),
                  "app.quit",
                  "thread.snooze",
                  "app.new",
                  "app.next",
                ],
    beside: machine,
    words: () => {
      const start = app.table.find("app.new");
      const isOffered = start !== undefined && app.table.possible(start) === true;
      // A sentence typed beside an open thread is most likely meant for its box.
      const there = app.beside()?.words?.() ?? null;
      const into = there && {
        key: there.key,
        take: (text: string) => {
          app.focusPage();
          there.take(text);
        },
      };
      if (!isOffered) return into && { ...into, says: (quoted) => `Tab writes ${quoted} there` };
      return {
        key: "ctrl+n",
        says: (quoted) =>
          into
            ? `Tab writes ${quoted} there, ^N to a new agent`
            : `^N writes ${quoted} to a new agent`,
        ...(into && { also: into }),
        take: (text) => {
          app.table.run("app.new");
          const line = app.page().line?.();
          if (!line?.focused) return;
          // What was begun there stays in front of it.
          const before = lineText(line.state).trim() === "" ? "" : "\n\n";
          line.change(insert(atEnd(line.state), withPieces(`${before}${text}`)));
        },
      };
    },
    stop: () => stopConnecting(app),
    ticking: () => connecting(app).length > 0 || (isBare() && isWaiting(app)),
    marked: () => (marked() || ticked().length > 0 ? ["thread"] : markedGroup() ? ["group"] : []),
    thread: () => marked()?.ref ?? null,
    body: (whole, view) => {
      const { width } = whole;
      const line = absence(width);
      const above = line === null ? 0 : view.small ? 1 : 2;
      if (line) {
        whole.text(1, 0, [icon("offline", QUIET), quiet(` ${line.words}`)], undefined, width - 2);
        if (line.cells > 0)
          whole.text(width - 1 - line.cells, 0, [
            { text: line.key, style: { bold: true } },
            quiet(line.label),
          ]);
        whole.hit({ x: 0, y: 0, width, height: 1 }, (event) => {
          if (event.action !== "press" || event.button !== "left") return false;
          const running = connecting(app).at(-1);
          if (running) running.setup.cancel();
          else app.table.run("connect.machine");
          return true;
        });
      }
      const surface = whole.sub({ x: 0, y: above, width, height: whole.height - above });
      height = surface.height;
      const first = isFirst();
      // The row it leads to can go while its machine connects.
      const isLed = arrival.isLed(state.mark);
      shape = { width, small: view.small };
      fit();
      if (opened !== null) {
        // A part of open threads shows as much as there is room for.
        const isWhole = isKeptOpen(opened) && !opened.startsWith("group:");
        state = withPart(state, opened, isWhole ? Infinity : OPENED_ROWS);
        opened = null;
      }
      state = arrival.place(state, {
        list,
        height,
        isLed,
        first: first ? () => firstMark(app, known.get().machines) : null,
        behind,
      });
      if (list.body.length + list.pinned.length === 0) {
        const quietly = silent();
        const lines = quietly
          ? [
              ...paragraph([bold(quietly.heading)], width),
              ...paragraph(quietly.text, width, { style: QUIET }),
            ]
          : paragraph(nothingHere(), width, { style: QUIET });
        for (const [row, line] of lines.entries())
          surface.text(0, row + 1, line.spans, undefined, width);
        return { above: 0, below: 0 };
      }
      const visible = visibleRows(list, height);
      const from = list.body.findIndex((item) => item?.kind === "fold" && item.key === WORKING);
      const isPart = (item: Item | null | undefined) => item?.kind === "row" || item === null;
      let to = from;
      while (from >= 0 && to + 1 < list.body.length && isPart(list.body[to + 1])) to += 1;
      working =
        from < 0 || (from < state.top + visible && to >= state.top)
          ? null
          : from >= state.top + visible
            ? "below"
            : "above";
      const hidden = drawList(surface, {
        callingWords: needWords,
        list,
        state,
        columns,
        focused: view.active,
        // A menu or a question over the page is about the marked row, not about the thread that is open there.
        open: app.page() === page ? state.mark : app.openKey(),
        onClick: (key) => {
          app.closeSheets();
          app.toList();
          state = markKey(state, list, height, key);
          enter();
        },
        onWheel: (rows) => set(scroll(state, list, height, rows)),
      });
      return {
        above: hidden.above,
        below: 0,
        aboveMore:
          hidden.calling > 0
            ? [quiet(", "), inked(needWords(hidden.calling), "needs", { bold: true })]
            : [],
      };
    },
    status: () => {
      const { threads } = app.overview();
      const together = ticked().length;
      if (together > 0 && !typing)
        return {
          left: [{ text: `${count(together, "thread")} ticked`, style: { bold: true } }],
          right: [],
        };
      if (filter === null || query().trim() === "") {
        const active = threads.filter(({ shelf }) => shelf === "active");
        const running = active.filter((row) => isWorking(row, app.overview())).length;
        const key = working === null || typing ? "" : working === "below" ? " n" : " p";
        const by = working === "above" ? -1 : 1;
        return {
          left: typing
            ? [{ text: "Filter", style: { bold: true } }]
            : running > 0
              ? [inked(`${running} working`, "working"), { text: key, style: { bold: true } }]
              : [],
          right:
            active.length > 0
              ? [quiet(count(active.length, "thread"))]
              : isEmpty(app)
                ? [quiet("no open threads")]
                : [],
          ...(key !== "" && { run: () => toPart(by, WORKING) }),
        };
      }
      const found = threads.filter((row) => matches(row, query(), app.overview())).length;
      return {
        left: typing
          ? [{ text: "Filter", style: { bold: true } }]
          : [quiet("Filter "), { text: query().trim() }],
        right: [quiet(`${found} of ${threads.length}`)],
      };
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: "Title, project, branch or state",
            focused: true,
            change: (next) => {
              const before = query();
              filter = next;
              hold.begin();
              // The best row is on top again, not the one that was marked before.
              if (before === query()) return;
              state = LIST_START;
              best = true;
            },
            focus: () => {},
          }
        : null,
    foot: (width) => {
      if (arrival.isBehind(state.mark)) return [];
      const row = marked();
      if (row) return aboutThread(row, app.overview(), app.clock.now(), width);
      if (isFirstRow(state.mark)) return [quiet(aboutFirst(state.mark!).foot)];
      return state.mark === null ? [] : [quiet("Enter opens or closes this part of the list")];
    },
    moves: {
      step: (by) => {
        hold.begin();
        set(move(state, list, height, by));
      },
      turn: (by) => {
        hold.begin();
        set(turnList(state, list, height, by));
      },
      jump: (by) => toPart(by),
      edge: (to) => {
        hold.begin();
        const threads = list.body.filter((item) => item?.kind === "row");
        const row = to === "start" ? threads[0] : threads.at(-1);
        // The end is the last thread. The folds below it are one more step away.
        if (row && (to === "start" || row.key !== state.mark))
          set(markKey(state, list, height, row.key));
        else set(move(state, list, height, to === "start" ? -Infinity : Infinity));
      },
      enter,
      other: () => {
        if (typing) typing = false;
        else {
          app.focusPage();
          // Its box says that this key leads there.
          const line = app.page().line?.();
          if (line?.idle === TAB_WRITES && !line.focused) app.page().moves?.other?.();
        }
        app.redraw();
      },
      filter: () => {
        filter = lineAgain(filter);
        typing = true;
        app.redraw();
      },
    },
    back: () => {
      if (ticked().length > 0 && !typing) {
        ticks = new Set();
        return true;
      }
      if (filter === null) {
        const running = connecting(app).at(-1);
        running?.setup.cancel();
        return running !== undefined;
      }
      filter = null;
      typing = false;
      return true;
    },
  };
  app.client.older.subscribe(() => app.redraw("data"));
  // With a second machine the work is found, however it came.
  app.client.overview.subscribe(() => {
    if (app.overview().hosts.filter(({ phase }) => phase === "connected").length > 1) noteWork(app);
  });
  return page;
}
