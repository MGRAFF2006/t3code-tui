/**
 * Tells the person about threads while the terminal is not in front: a bell, a notification of the system, and the
 * progress in the tab. On the page nothing pops up; there the count and Ctrl+G do this. What counts are T3's own kinds:
 * approvals, questions and failures always, finished turns unless somebody only wants to be called.
 */
import { hide } from "../hiding.ts";
import { resolveThreadAlertKinds } from "@t3tools/client-runtime/state/thread-alert-kinds";
import type { Overview, ThreadRow } from "../../client/types.ts";
import type { Terminal } from "../../term/types.ts";
import type { Settings } from "../settings.ts";
import { isAway } from "../threads/steady.ts";
import type { Clock } from "../types.ts";

/** Short enough to be news, long enough that an answer given elsewhere, or by a rule, comes first. */
const SETTLE_MS = 1_000;
/** Without a word about the front, a terminal nobody typed in for this long is one nobody looks at. */
const IDLE_MS = 2 * 60_000;
const MANY = 3;

export type AlertKind = "needs" | "failed" | "done";
interface Alert {
  readonly kind: AlertKind;
  readonly title: string;
}

const NEEDS: Partial<Record<ThreadRow["status"], string>> = {
  approval: "Approval needed",
  input: "Input needed",
  action: "Input needed",
  request: "Guest request",
};
const TITLES = { limited: "Usage limit reached", failed: "Thread failed" } as const;

/** What a thread in this state would say, in the words of the desktop app. */
export function alertOf(row: ThreadRow): Alert | null {
  if (row.shelf !== "active") return null;
  const needs = NEEDS[row.status];
  if (needs !== undefined) return { kind: "needs", title: needs };
  if (row.planReady) return { kind: "needs", title: "Plan ready" };
  if (row.status === "limited") return { kind: "failed", title: TITLES.limited };
  if (row.status === "failed") return row.unread ? { kind: "failed", title: TITLES.failed } : null;
  return row.unread ? { kind: "done", title: "Thread completed" } : null;
}

export interface Alerts {
  /** After the threads changed. */
  readonly look: () => void;
  /** Somebody can see the terminal, as far as it tells. */
  readonly isFront: () => boolean;
  readonly focus: (isFront: boolean) => void;
  /** Somebody typed or clicked. */
  readonly used: () => void;
  /** Whether the thread that is open works now. */
  readonly working: (now: boolean) => void;
  readonly stop: () => void;
}

export function createAlerts(options: {
  readonly terminal: Pick<
    Terminal,
    "bell" | "notify" | "clearNotifications" | "progress" | "capabilities"
  >;
  readonly clock: Clock;
  readonly settings: () => Settings;
  readonly overview: () => Overview;
}): Alerts {
  const { terminal, clock, settings, overview } = options;
  /** What each thread said last. Machines that are away keep theirs, so coming back repeats nothing. */
  const known = new Map<string, string>();
  const waiting = new Map<string, string>();
  let isFront = true;
  let lastUse = clock.now();
  let begun = false;
  let shown: "busy" | "none" = "none";
  let stopWaiting: (() => void) | null = null;

  const inFront = () =>
    isFront && (terminal.capabilities.focusEvents || clock.now() - lastUse < IDLE_MS);
  const wanted = ({ kind }: Alert) => {
    const { alertNeeds, alertFailed, alertDone } = settings();
    const kinds = resolveThreadAlertKinds(!alertDone);
    if (kind === "needs") return alertNeeds && kinds.notifyOnApproval;
    return kind === "failed" ? alertFailed && kinds.notifyOnFailure : kinds.notifyOnCompletion;
  };

  const tell = () => {
    stopWaiting = null;
    const due = [...waiting];
    waiting.clear();
    if (inFront()) return;
    const rows = new Map(overview().threads.map((row) => [row.key, row]));
    const news = due.flatMap(([key, said]) => {
      const row = rows.get(key);
      const alert = row && alertOf(row);
      // Answered, read or gone on meanwhile.
      return row && alert && alert.title === said && wanted(alert) ? [{ row, alert }] : [];
    });
    if (news.length === 0) return;
    if (settings().bell) terminal.bell();
    if (!settings().notifications) return;
    const told = (text: string) => (settings().broadcast ? hide(text) : text);
    if (news.length > MANY) {
      const calls = news.filter(({ alert }) => alert.kind === "needs").length;
      terminal.notify(
        calls > 0 ? `${calls} threads need you` : `${news.length} threads have news`,
        told(news.map(({ row }) => row.title).join(", ")),
        "",
      );
      return;
    }
    for (const { row, alert } of news)
      terminal.notify(
        told(alert.title),
        told(row.projectTitle === "" ? row.title : `${row.title}, ${row.projectTitle}`),
        row.key,
      );
  };

  return {
    isFront: inFront,
    look: () => {
      const now = overview();
      // What was there before we came is no news.
      const isFirst = !begun;
      if (now.freshness !== "live") return;
      begun = true;
      const listed = new Set<string>();
      for (const row of now.threads) {
        listed.add(row.key);
        if (isAway(now, row)) continue;
        const alert = alertOf(row);
        const said = alert?.title ?? "";
        const isNew = !known.has(row.key);
        if (known.get(row.key) === said) continue;
        known.set(row.key, said);
        if (said === "") waiting.delete(row.key);
        // A thread of a machine that was only connected now has history too, but one that calls is worth it.
        else if (!isFirst && !(isNew && alert?.kind !== "needs")) waiting.set(row.key, said);
      }
      for (const key of known.keys()) if (!listed.has(key)) known.delete(key);
      if (waiting.size > 0) stopWaiting ??= clock.later(SETTLE_MS, tell);
    },
    focus: (next) => {
      isFront = next;
      if (next) terminal.clearNotifications();
    },
    used: () => {
      lastUse = clock.now();
    },
    working: (now) => {
      const next = now && settings().progress ? "busy" : "none";
      if (next === shown) return;
      shown = next;
      terminal.progress(next);
    },
    stop: () => {
      stopWaiting?.();
      terminal.progress("none");
      terminal.clearNotifications();
    },
  };
}
