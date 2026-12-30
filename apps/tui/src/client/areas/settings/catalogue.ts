/**
 * The settings a machine keeps, in the names, words and order of the desktop app, which has them only in its own pages.
 * Lists of servers, devices, keys and the like have pages of their own there and are left out.
 */
import {
  IDLE_COMPACTION_MODES,
  MAX_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
  MIN_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
  type ServerSettings,
} from "@t3tools/contracts/settings";
import type { OtlpSignal } from "@t3tools/contracts/server";
import type { SettingKind } from "./types.ts";

export interface Definition {
  readonly key: keyof ServerSettings;
  /** Set for one part of a setting that is an object. */
  readonly field?: string;
  readonly label: string;
  readonly group: string;
  readonly kind: SettingKind;
  readonly explanation?: string;
  /** Older servers would not keep it. */
  readonly needs?: "previewTunnelSetting" | "settledWorktreeCleanup";
  /** An address that takes this kind of data. T3 can try it. */
  readonly takes?: OtlpSignal;
}

const SWITCH: SettingKind = { type: "switch" };
const choice = (choices: Readonly<Record<string, string>>, none?: string): SettingKind => ({
  type: "choice",
  choices: [
    ...(none === undefined ? [] : [{ value: null, label: none }]),
    ...Object.entries(choices).map(([value, label]) => ({ value, label })),
  ],
});
const text = (placeholder: string, lines = false): SettingKind => ({
  type: "text",
  lines,
  placeholder,
});
const days = (least: number): SettingKind => ({
  type: "number",
  least,
  most: 3650,
  unit: "days",
  off: "Off",
});
const seconds = (least: number): SettingKind => ({
  type: "number",
  least,
  most: 86_400,
  unit: "seconds",
  off: null,
});
const model = (off: string | null): SettingKind => ({ type: "model", off });

const inGroup = (group: string, definitions: ReadonlyArray<Omit<Definition, "group">>) =>
  definitions.map((definition): Definition => ({ ...definition, group }));

export const CATALOGUE: ReadonlyArray<Definition> = [
  ...inGroup("New threads", [
    { key: "defaultModelSelection", label: "Default model", kind: model("Automatic") },
    {
      key: "fallbackModelSelection",
      label: "Fallback model",
      kind: model("Off"),
      explanation: "Used for new threads when the default model's provider is out of usage.",
    },
    {
      key: "defaultRuntimeMode",
      label: "Permissions",
      kind: choice({
        "approval-required": "Supervised",
        "auto-accept-edits": "Auto-accept edits",
        auto: "Auto",
        "full-access": "Full access",
      }),
      explanation: "What an agent may do without asking, in threads that start from now on.",
    },
    {
      key: "defaultThreadEnvMode",
      label: "Workspace",
      kind: choice({ local: "Current checkout", worktree: "New worktree" }, "As the project says"),
    },
    {
      key: "newWorktreesStartFromOrigin",
      label: "Start from remote",
      kind: SWITCH,
      explanation:
        "Uses the latest commit of the base branch’s tracked remote branch. Uses your local branch if that remote branch is missing.",
    },
    {
      key: "worktreeSubmodules",
      label: "Submodules",
      kind: choice(
        { recursive: "Recursive", "top-level": "Top level only", none: "Skip" },
        "As the project says",
      ),
    },
    {
      key: "worktreesDirectory",
      label: "Worktree location",
      kind: text("T3 home folder"),
      explanation:
        "Folder where new worktrees are created. Existing worktrees stay where they are. Leave empty to use the T3 home folder.",
    },
  ]),
  ...inGroup("Threads", [
    {
      key: "sidebarAutoSettleOnMerge",
      label: "Auto-settle merged threads",
      kind: SWITCH,
      explanation:
        "Settle a thread when its pull request merges. Closed pull requests still settle automatically.",
    },
    {
      key: "sidebarAutoSettleAfterDays",
      label: "Auto-settle inactive threads",
      kind: {
        type: "number",
        least: MIN_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
        most: MAX_SIDEBAR_AUTO_SETTLE_AFTER_DAYS,
        unit: "days",
        off: "Never",
      },
      explanation: "Threads with no activity for this long settle automatically.",
    },
    {
      key: "sidebarAutoSettleKeepPullRequests",
      label: "Keep threads with a PR",
      kind: SWITCH,
      explanation:
        "Inactivity does not settle threads with a pull request. Merge and close still do.",
    },
    {
      key: "snoozePresets",
      label: "Snooze times",
      kind: text("1h, today 18:00, monday 09:00"),
      explanation:
        "What z offers, on every device: 90m, 3h, 2d, today 18:00 or monday 09:00, with commas between. “Indefinitely” is always there.",
    },
    {
      key: "snoozeLimitedThreads",
      label: "Snooze until limits reset",
      kind: SWITCH,
      explanation:
        "Snooze threads until their usage limits reset. Enable auto-resume to continue the agent after the reset.",
    },
    {
      key: "autoResumeLimitedThreads",
      label: "Resume after usage limits",
      kind: SWITCH,
      explanation:
        "Automatically resume threads when their usage limits reset. You can cancel auto-resume in each thread.",
    },
    {
      key: "idleCompaction",
      label: "Compact idle threads",
      kind: choice(
        Object.fromEntries(IDLE_COMPACTION_MODES.map(({ value, label }) => [value, label])),
      ),
      explanation:
        "When to compact an idle Claude thread over 200,000 tokens: after you return, just before its prompt cache expires, or never.",
    },
    {
      key: "promptSuggestionsEnabled",
      label: "Suggest next prompt",
      kind: SWITCH,
      explanation:
        "Show a predicted next message in the empty box after a turn, for providers that support it. Each is an extra cached request on your plan.",
    },
    {
      key: "responseStreamingMode",
      label: "Response streaming",
      kind: choice({ turn: "Wait for the full response", paragraph: "Show finished paragraphs" }),
    },
  ]),
  ...inGroup("Text generation", [
    {
      key: "textGenerationModelSelection",
      label: "Text generation model",
      kind: model(null),
      explanation:
        "For thread titles and other generated text. Source control has its own setting.",
    },
    {
      key: "threadTitleInstructions",
      label: "Thread title instructions",
      kind: text("Keep titles to a few words. Lead with the main subject.", true),
      explanation: "Appended to the prompt for new and regenerated thread titles.",
    },
  ]),
  ...inGroup("Commits & pull requests", [
    {
      key: "sourceControlWriterModelSelection",
      label: "Source control writer model",
      kind: model("Text generation model"),
      explanation: "Model for commit messages, pull request text and branch names.",
    },
    {
      key: "sourceControlWritingStyle",
      field: "mode",
      label: "Commit and pull request writing",
      kind: choice({
        repo_conventions: "Repository conventions",
        conventional_commits: "Conventional commits",
        custom: "Custom",
      }),
    },
    {
      key: "sourceControlWritingStyle",
      field: "customInstructions",
      label: "Writing instructions",
      kind: text("Only used with Custom", true),
    },
    {
      key: "sourceControlWritingStyle",
      field: "followChangeRequestTemplates",
      label: "Follow pull request templates",
      kind: SWITCH,
      explanation: "Use the repository's pull request template when it has one.",
    },
    {
      key: "removeAgentCreditsOnMerge",
      label: "Remove agent credits when merging",
      kind: SWITCH,
      explanation:
        "Remove recognized agent credit lines from merge and squash messages on hosts that support it, keeping human co-authors.",
    },
    {
      key: "pullRequestMergeMethod",
      label: "Default merge method",
      kind: choice(
        {
          merge: "Merge",
          squash: "Squash and merge",
          rebase: "Rebase and merge",
          "fast-forward": "Fast-forward merge",
        },
        "Last selected",
      ),
    },
    {
      key: "branchNamingMode",
      label: "Worktree branch naming",
      kind: choice({ static: "Static prefix", semantic: "Semantic prefix", custom: "Custom" }),
      explanation: "Choose how new worktree branches are named from your first message.",
    },
    {
      key: "branchNamePrefix",
      label: "Branch prefix",
      kind: text("No prefix"),
      explanation: "For example, t3 or t3/ produces t3/add-search. Leave empty for no prefix.",
    },
    {
      key: "branchNameInstructions",
      label: "Branch naming instructions",
      kind: text("Only used with Custom", true),
      explanation: "Appended to the naming prompt. The model returns the complete branch name.",
    },
    {
      key: "reviewGuidesEnabled",
      label: "Review guides (beta)",
      kind: SWITCH,
      explanation:
        "Add a guide to pull requests. An agent explains the changes and points out decisions that need review.",
    },
    {
      key: "reviewGuideModelSelection",
      label: "Review guide model",
      kind: model("Text generation model"),
      explanation: "Only an agent that can look around in the code writes one.",
    },
    {
      key: "reviewGuideInstructions",
      label: "Review guide instructions",
      kind: text("Nothing more", true),
      explanation: "What every guide should also look at.",
    },
  ]),
  ...inGroup("Projects", [
    {
      key: "defaultAutoPull",
      label: "Automatically pull",
      kind: SWITCH,
      explanation:
        "Keeps the checkout up to date in the background while nothing in it is changed.",
    },
    {
      key: "addProjectBaseDirectory",
      label: "Add project starts in",
      kind: text("~/"),
    },
    {
      key: "ghqCloneLayout",
      label: "Clone into host folders",
      kind: SWITCH,
      explanation: "Clones go to github.com/owner/repo under the folder above, like ghq.",
    },
  ]),
  ...inGroup("Agents", [
    { key: "enableAgentBrowserAccess", label: "Agent browser access", kind: SWITCH },
    { key: "enableAgentDeviceAccess", label: "Agents can use devices", kind: SWITCH },
    {
      key: "agentFeedback",
      field: "mode",
      label: "Agent feedback",
      kind: choice({ off: "Off", "on-request": "When I ask", auto: "Automatic" }),
      explanation:
        "Whether agents may write a report about T3 for its makers. You approve each one.",
    },
    {
      key: "continueThreadsAfterServerUpdate",
      label: "Continue threads after restarts",
      kind: SWITCH,
      explanation:
        "Automatically resume interrupted threads after an update, crash, or machine restart.",
    },
    {
      key: "enableProviderUpdateChecks",
      label: "Provider update checks",
      kind: SWITCH,
      explanation:
        "Check installed provider CLIs for newer versions and fetch model catalog updates. When off, new models may not appear.",
    },
    {
      key: "autoUpdateProviders",
      label: "Automatically update provider CLIs",
      kind: SWITCH,
      explanation: "Install newer provider CLIs when no agent is working.",
    },
  ]),
  ...inGroup("This machine", [
    {
      key: "environmentName",
      label: "Name",
      kind: text("The machine's name"),
    },
    {
      key: "keepAwakeWhileAgentsWork",
      label: "Keep awake while agents work",
      kind: SWITCH,
      explanation:
        "Stop the computer from going to sleep while agents are working. Closing a laptop lid still puts it to sleep.",
    },
    {
      key: "backgroundActivity",
      field: "profile",
      label: "Background activity",
      kind: choice({
        balanced: "Balanced",
        performance: "Performance",
        "battery-saver": "Battery saver",
      }),
    },
    ...[
      {
        field: "automaticGitFetchInterval",
        label: "Git fetch interval",
        kind: seconds(0),
        explanation: "Refresh remote branch status in the background. 0 turns it off.",
      },
      {
        field: "providerHealthRefreshInterval",
        label: "Provider health interval",
        kind: seconds(0),
        explanation: "Refresh provider availability, versions, and auth state. 0 turns it off.",
      },
      {
        field: "hostPowerMonitorActiveInterval",
        label: "Host power monitor",
        kind: seconds(5),
        explanation: "Poll host power state while clients are active.",
      },
      {
        field: "hostPowerMonitorIdleInterval",
        label: "Idle host monitor",
        kind: seconds(5),
        explanation: "Poll host power state when no foreground client is active.",
      },
      { field: "pauseWhenHostLocked", label: "Pause when host is locked", kind: SWITCH },
      { field: "pauseWhenHostLowPower", label: "Pause on host low power", kind: SWITCH },
      { field: "pauseWhenClientLowPower", label: "Pause on client low power", kind: SWITCH },
      { field: "pauseWhenOnBattery", label: "Pause on battery", kind: SWITCH },
    ].map((part) => ({
      explanation:
        "Background work waits meanwhile. Another choice under Background activity takes this back.",
      ...part,
      key: "backgroundActivity" as const,
    })),
    {
      key: "requireConnectDeviceApproval",
      label: "Require approval for new devices",
      kind: SWITCH,
    },
    {
      key: "enablePreviewTunnel",
      label: "Preview tunnel",
      kind: SWITCH,
      explanation:
        "Lets other devices open this machine's local servers: browser tabs loaded on the device and port forwarding. Off: browser tabs stream from this machine.",
      needs: "previewTunnelSetting",
    },
  ]),
  ...inGroup("Storage", [
    {
      key: "storageCleanup",
      field: "worktreeOnDelete",
      label: "Delete worktrees with deleted threads",
      kind: SWITCH,
      explanation:
        "Remove unused worktrees when active or archived threads are deleted. Worktrees with local changes are kept.",
    },
    {
      key: "storageCleanup",
      field: "worktreeOnMerge",
      label: "Delete merged worktrees",
      kind: SWITCH,
      explanation:
        "Remove worktrees whose pull request is merged and whose commits are included in the default branch.",
    },
    {
      key: "storageCleanup",
      field: "worktreeAfterDays",
      label: "Delete inactive worktrees",
      kind: days(1),
      explanation:
        "Remove worktrees after their threads have been inactive for this many days. Branches and thread history are kept.",
    },
    {
      key: "storageCleanup",
      field: "worktreeSettledAfterDays",
      label: "Delete settled worktrees",
      kind: days(0),
      explanation:
        "Remove worktrees this many days after their thread settles. Set 0 days to remove them at the next cleanup. Branches and thread history are kept.",
      needs: "settledWorktreeCleanup",
    },
    {
      key: "storageCleanup",
      field: "worktreeUnchanged",
      label: "Delete unchanged worktrees",
      kind: SWITCH,
      explanation: "Remove worktrees with no commits beyond the default branch.",
    },
    {
      key: "storageCleanup",
      field: "worktreeKeepWhen",
      label: "Keep worktrees with local changes",
      kind: choice({
        "any-local-files": "Any local files",
        "uncommitted-changes": "Uncommitted changes",
        "tracked-changes": "Edited tracked files",
      }),
      explanation:
        "What the rules above leave alone. Except with Any local files, ignored files such as .env are deleted with the worktree.",
    },
    {
      key: "storageCleanup",
      field: "browserArtifactsAfterDays",
      label: "Delete old browser artifacts",
      kind: days(1),
      explanation:
        "Delete saved browser captures after this many days. Older capture links will no longer open.",
    },
    {
      key: "storageCleanup",
      field: "logsAfterDays",
      label: "Delete old rotated logs",
      kind: days(1),
      explanation: "Delete inactive rotated log files after this many days. Current logs are kept.",
    },
  ]),
  ...inGroup("Usage", [
    {
      key: "usageHistoryRetentionDays",
      label: "Keep usage data",
      kind: { type: "number", least: 1, most: 3650, unit: "days", off: "Forever" },
      explanation:
        "How far back tokens and costs are counted. T3 forgets its older counts. What the agents keep themselves stays.",
    },
  ]),
  ...inGroup("Privacy & telemetry", [
    {
      key: "telemetryTier",
      label: "Telemetry",
      kind: choice({ off: "Off", minimal: "Minimal", full: "Full" }),
      explanation:
        "Minimal sends basic usage data, such as the providers and models you use. Full also sends error reports, performance data and custom model names.",
    },
  ]),
  ...inGroup(
    "OpenTelemetry export",
    (
      [
        ["traces", "otlpTracesUrl", "Traces endpoint"],
        ["metrics", "otlpMetricsUrl", "Metrics endpoint"],
        ["logs", "otlpLogsUrl", "Logs endpoint"],
      ] as const
    ).map(([takes, field, label]) => ({
      key: "observability",
      field,
      label,
      takes,
      kind: {
        type: "text",
        lines: false,
        placeholder: `http://localhost:4318/v1/${takes}`,
        off: "off",
      },
      explanation: `T3 sends its own ${takes} to this OTLP receiver. It holds from the next start of the server on.`,
    })),
  ),
  ...inGroup("Beta", [
    { key: "threadGroupsEnabled", label: "Thread groups", kind: SWITCH },
    {
      key: "guestSharingEnabled",
      label: "Guest links",
      kind: SWITCH,
      explanation: "Off refuses new links to this machine's threads and pauses existing ones.",
    },
    {
      key: "workflowsEnabled",
      label: "Workflows",
      kind: SWITCH,
      explanation:
        "Run multi-step workflows from files in the workflows folder of this server's T3 home.",
    },
    { key: "backgroundCompactionEnabled", label: "Background compaction", kind: SWITCH },
    {
      key: "fastWorktreeCheckout",
      label: "Fast worktree checkout",
      kind: SWITCH,
      explanation: "Prepares a new thread’s worktree while you type.",
    },
    {
      key: "deleteOldToolCalls",
      label: "Delete old tool calls",
      kind: SWITCH,
      explanation:
        "Permanently delete tool calls and reasoning of threads that are idle for long. Messages and answers stay.",
    },
  ]),
];
