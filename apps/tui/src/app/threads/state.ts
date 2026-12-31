/** What a thread's state looks like and says. The words are those of the desktop app. */
import { needsAccess } from "../connect/known.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import type { Ink, Span } from "../../ui/types.ts";
import type { Overview, ThreadRow } from "../../client/types.ts";
import type { App } from "../types.ts";
import { isAway, isFromLastRun } from "./steady.ts";

export interface ThreadState {
  readonly symbol: SymbolName | null;
  readonly words: string;
  readonly ink: Ink;
  /** Somebody should look here. */
  readonly loud: boolean;
  /** The thread goes no further without the person. */
  readonly calls: boolean;
}

const state = (symbol: SymbolName | null, words: string, ink: Ink, loud = false): ThreadState => ({
  symbol,
  words,
  ink,
  loud,
  calls: ink === "needs",
});

const READ = state(null, "", "quiet");

const BY_STATUS: Partial<Record<ThreadRow["status"], ThreadState>> = {
  approval: state("approval", "Pending Approval", "needs", true),
  input: state("input", "Awaiting Input", "needs", true),
  action: state("input", "Needs you", "needs", true),
  request: state("input", "Guest Request", "needs", true),
  connecting: state("offline", "Connecting", "quiet"),
  reconnecting: state("offline", "Reconnecting", "quiet"),
  offline: state("offline", "Offline", "quiet"),
  failed: state("failed", "Failed", "failed", true),
  limited: state("limited", "Limited", "woke", true),
};
const PLAN = state("plan", "Plan Ready", "needs", true);
const WOKE = state("woke", "Woke", "woke", true);
const DONE = state("done", "Done", "done", true);
const RUNNING = state("running", "Running command", "running");
const PREPARING = state("working", "Setting up", "working");
const WORKING = state("working", "Working", "working");
const WAITING = state("waiting", "Waiting", "quiet");
const PAUSED = state("waiting", "Paused", "quiet");
const CUT_OFF = state("waiting", "Interrupted", "woke", true);
const UNSENT = state("draft", "Not sent yet", "woke", true);
const REFUSED = state("failed", "Not sent", "failed", true);
const DRAFT = state("draft", "Draft", "quiet");

const AWAY = state("offline", "Offline", "quiet");
/** Its machine is there and does not let this client in. */
const NO_ACCESS = state("offline", "No access", "quiet");
const awayState = (row: ThreadRow, { hosts }: Overview) => {
  const host = hosts.find(({ environmentId }) => environmentId === row.ref.environmentId);
  return host !== undefined && needsAccess(host) ? NO_ACCESS : AWAY;
};

export function stateOf(row: ThreadRow, overview: Overview): ThreadState {
  // It is only here, so it says the same whether its machine is there or not.
  if (row.unsent) return row.status === "failed" ? REFUSED : UNSENT;
  if (isAway(overview, row))
    return row.waitsHere === true && row.shelf !== "settled" ? UNSENT : awayState(row, overview);
  // What is put away asks for nothing, also when nobody looked at how it ended.
  if (row.shelf === "settled") return READ;
  // The list kept from the last run does not know what was read since, here or in another app.
  const isOld = row.unread && isFromLastRun(overview, row);
  const known = BY_STATUS[row.status];
  if (known) return isOld && row.status === "failed" ? READ : known;
  if (row.planReady) return PLAN;
  if (row.cutOff) return CUT_OFF;
  if (row.woke) return WOKE;
  if (row.unread && !isOld) return DONE;
  if (row.terminalRunning) return RUNNING;
  if (row.status === "preparing") return PREPARING;
  if (row.status === "working") return WORKING;
  if (row.status === "waiting") return WAITING;
  if (row.paused) return PAUSED;
  return row.hasDraft ? DRAFT : READ;
}

export const stateIcon = ({ symbol, ink }: ThreadState): Span | null =>
  symbol === null ? null : icon(symbol, { bold: true, ink });

const NEEDS: ReadonlySet<ThreadRow["status"]> = new Set(["approval", "input", "action", "request"]);

const needsYou = (row: ThreadRow) =>
  row.shelf === "active" && (NEEDS.has(row.status) || row.planReady);

/** The threads that wait for the person, on machines that can take an answer. */
export const waiting = (overview: Overview): ReadonlyArray<ThreadRow> =>
  overview.threads.filter((row) => needsYou(row) && !isAway(overview, row));

const withNews = (overview: Overview): ReadonlyArray<ThreadRow> =>
  overview.threads.filter(
    (row) => row.shelf === "active" && stateOf(row, overview).loud && !needsYou(row),
  );

/** Threads Ctrl+G already went to. Another change of the thread makes it new again. */
const passed = new WeakMap<App["client"], Set<string>>();
const markOf = (row: ThreadRow) => `${row.key} ${row.updatedAt} ${row.status}`;

/**
 * All that wait for you, in the order of the list and again from the start; only when there is none, those with news.
 * `none` says why there is nothing to go to.
 */
export function nextForYou(app: App): ThreadRow | { readonly none: string } {
  const seen = passed.get(app.client) ?? new Set<string>();
  passed.set(app.client, seen);
  const page = app.page().thread?.();
  const here = page && !app.page().places().includes("list") ? app.rowOf(page) : null;
  if (here) seen.add(markOf(here));
  const overview = app.overview();
  const all = waiting(overview);
  const others = all.filter((row) => row.key !== here?.key);
  if (others.length === 0 && all.length > 0) return { none: "No other thread needs you." };
  const wanted =
    others.length > 0 ? others : withNews(overview).filter((row) => row.key !== here?.key);
  const next = wanted.find((row) => !seen.has(markOf(row)));
  if (next) return next;
  seen.clear();
  if (here) seen.add(markOf(here));
  return wanted[0] ?? { none: "No thread needs you and none has news." };
}
