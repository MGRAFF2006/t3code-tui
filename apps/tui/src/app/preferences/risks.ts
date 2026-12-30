/** Settings that delete something or let more happen without a person, and what to say before that. */
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Setting as Kept, SettingValue } from "../../client/areas/settings/types.ts";
import { PERMISSION_NOTES, PERMISSIONS } from "../options/groups.ts";
import type { App } from "../types.ts";

export interface Risk {
  /** What is lost or allowed from then on, on this machine or in this project. */
  readonly text: string;
  readonly yes: string;
  /** What Ctrl+Z does afterwards, where that is not simply the way back. */
  readonly back?: string;
}

type Judge = (place: string, next: SettingValue, now: SettingValue) => Risk | null;

const turning =
  (to: boolean, text: (place: string) => string, back?: string): Judge =>
  (place, next, now) =>
    next === to && now !== to
      ? { text: text(place), yes: to ? "Switch it on" : "Switch it off", ...(back && { back }) }
      : null;

const RULE_BACK = "^Z takes the rule back, not what it deleted";
const GONE = "What is deleted cannot be brought back.";
/** A number of days: null keeps everything, fewer days delete more. */
const deleting =
  (what: (place: string) => string): Judge =>
  (place, next, now) => {
    const isMore = typeof next === "number" && (typeof now !== "number" || next < now);
    return isMore
      ? {
          text: `${what(place)} ${next === 0 ? "at the next cleanup" : `after ${next === 1 ? "a day" : `${next} days`}`}. ${GONE}`,
          yes: "Delete them then",
          back: RULE_BACK,
        }
      : null;
  };
const BRANCHES = "Branches and threads stay.";
const deletesWorktrees = (when: string) =>
  turning(
    true,
    (place) => `T3 Code then deletes worktrees of ${place} ${when}. ${BRANCHES} ${GONE}`,
    RULE_BACK,
  );
/** From careful to free, for choices. */
const loosening =
  (order: ReadonlyArray<string>, text: (place: string) => string, back?: string): Judge =>
  (place, next, now) =>
    order.indexOf(String(next)) > order.indexOf(String(now))
      ? { text: text(place), yes: "Change it", ...(back && { back }) }
      : null;

/** From careful to free. */
const MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];
const modeIndex = (value: SettingValue) => MODES.findIndex((mode) => mode === value);

const RISKS: Readonly<Record<string, Judge>> = {
  deleteOldToolCalls: turning(
    true,
    (place) =>
      `T3 Code then deletes for good, in all threads of ${place}: tool calls and thinking of subagents idle for 2 days and of other threads idle for 30 days, and long tool output from before a compaction after 2 days. It does so while its database is over 1 GiB. Messages and answers stay. What is deleted cannot be brought back.`,
    "^Z switches it off, but brings nothing back",
  ),
  defaultRuntimeMode: (place, next, now) => {
    const mode = MODES[modeIndex(next)];
    if (mode === undefined || modeIndex(next) <= modeIndex(now)) return null;
    return {
      text: `Agents in new threads of ${place} may do more without asking. ${PERMISSIONS[mode]}: ${PERMISSION_NOTES[mode]}. Threads that are there keep what they have.`,
      yes: "Allow it",
    };
  },
  enableAgentBrowserAccess: turning(
    true,
    (place) => `Agents on ${place} may then use the shared browser, with what it is signed in to.`,
  ),
  enableAgentDeviceAccess: turning(
    true,
    (place) => `Agents on ${place} may then use its simulators, emulators and connected devices.`,
  ),
  guestSharingEnabled: turning(
    true,
    (place) =>
      `Threads of ${place} can then be opened by whoever has a guest link. Links made earlier work again.`,
  ),
  "storageCleanup.worktreeOnDelete": deletesWorktrees("together with their threads"),
  "storageCleanup.worktreeOnMerge": deletesWorktrees("once their pull request is merged"),
  "storageCleanup.worktreeUnchanged": deletesWorktrees("that have no commits of their own"),
  "storageCleanup.worktreeAfterDays": deleting(
    (place) => `T3 Code then deletes worktrees of ${place} whose threads rest. ${BRANCHES} They go`,
  ),
  "storageCleanup.worktreeSettledAfterDays": deleting(
    (place) =>
      `T3 Code then deletes worktrees of ${place} whose threads are settled. ${BRANCHES} They go`,
  ),
  "storageCleanup.browserArtifactsAfterDays": deleting(
    (place) =>
      `T3 Code then deletes what was captured in the browser on ${place}. Links to it stop working. It goes`,
  ),
  "storageCleanup.logsAfterDays": deleting(
    (place) => `T3 Code then deletes old log files on ${place}. They go`,
  ),
  usageHistoryRetentionDays: deleting(
    (place) =>
      `T3 Code then forgets what it counted of tokens and costs on ${place}. What the agents keep themselves stays. The counts go`,
  ),
  "storageCleanup.worktreeKeepWhen": loosening(
    ["any-local-files", "uncommitted-changes", "tracked-changes"],
    (place) =>
      `The rules for worktrees of ${place} then keep less: files that Git ignores, such as .env, are deleted with a worktree, and with “Edited tracked files” new files too. ${GONE}`,
    RULE_BACK,
  ),
  telemetryTier: loosening(
    ["off", "minimal", "full"],
    (place) =>
      `${place} then sends more to the makers of T3 Code. Minimal: which providers and models are used. Full: also errors, how fast things are and names of own models.`,
  ),
  enablePreviewTunnel: turning(
    true,
    (place) =>
      `Whoever may use ${place} can then open the servers that run on it, such as dev servers, from other devices.`,
  ),
  workflowsEnabled: turning(
    true,
    (place) =>
      `Files in the workflows folder of ${place} can then start agents by themselves: at a time, or when something happens elsewhere. Nobody is asked before each run.`,
  ),
  requireConnectDeviceApproval: turning(
    false,
    (place) =>
      `New devices of your T3 account then reach ${place} without anybody approving them there.`,
  ),
};

export const riskOf = ({ id, value }: Kept, place: string, next: SettingValue): Risk | null =>
  RISKS[id]?.(place, next, value) ?? null;

/** True after a yes. Everything else leaves the setting as it is. */
export const confirmed = (
  app: App,
  { label }: Kept,
  place: string,
  { text, yes }: Risk,
): Promise<boolean> =>
  new Promise((resolve) => {
    app.open({
      kind: "choose",
      title: `“${label}” for ${place}?`,
      text,
      answers: [
        { key: "y", label: yes, run: () => resolve(true) },
        { key: "n", label: "Leave it as it is", run: () => resolve(false) },
      ],
      // The sheet is closed before its answer runs.
      closed: () => queueMicrotask(() => resolve(false)),
    });
  });
