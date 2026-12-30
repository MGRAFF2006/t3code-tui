/** The same projects and situations as the seeded test server, with fixed ids and times. */
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { PLAIN } from "./areas/manage/fake.ts";
import { FakeThread } from "./fake-thread.ts";
import type { Host, ModelChoice, Project, ThreadRow } from "./types.ts";

export const FAKE_NOW = Date.parse("2026-12-29T20:00:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const HOMELAB = EnvironmentId.make("env-homelab");
const LAPTOP = EnvironmentId.make("env-laptop");

export const fakeHosts: ReadonlyArray<Host> = [
  {
    environmentId: HOMELAB,
    label: "homelab-dev",
    local: true,
    phase: "connected",
    signIn: false,
    problem: null,
    notice: null,
    rights: AuthAdministrativeClientScopes,
    retryAt: null,
    lastContact: null,
    web: "http://127.0.0.1:3773",
  },
  {
    environmentId: LAPTOP,
    label: "laptop",
    local: false,
    phase: "offline",
    signIn: false,
    problem: "laptop does not answer. Check that it is awake and T3 Code is running there.",
    notice: null,
    rights: AuthAdministrativeClientScopes,
    retryAt: FAKE_NOW + 12_000,
    lastContact: FAKE_NOW - 2 * 60 * MINUTE,
  },
];

const project = (environmentId: EnvironmentId, id: string, path: string): Project => ({
  environmentId,
  id: ProjectId.make(id),
  title: id,
  path,
  scratch: false,
  pinned: false,
  archived: false,
  threads: 0,
  repository: true,
});
export const fakeProjects = {
  scoreboard: project(HOMELAB, "scoreboard", "/home/mathis/Projects/scoreboard"),
  site: project(HOMELAB, "judo-club-site", "/home/mathis/Projects/judo-club-site"),
  homelab: project(LAPTOP, "homelab", "/home/mathis/Projects/homelab"),
};

const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");
const model = (instanceId: ProviderInstanceId, slug: string): ModelSelection => ({
  instanceId,
  model: slug,
});
const EFFORT = {
  id: "effort",
  label: "Reasoning",
  value: "high",
  usual: "high",
  choices: [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "xhigh", label: "Extra high" },
  ],
};
const FAST = {
  id: "fastMode",
  label: "Fast mode",
  value: false,
  usual: false,
  choices: [
    { value: true, label: "On" },
    { value: false, label: "Off" },
  ],
};
const choice = (
  selection: ModelSelection,
  label: string,
  providerLabel: string,
  rest: Partial<ModelChoice> = {},
): ModelChoice => ({
  selection,
  label,
  providerLabel,
  unavailable: null,
  isDefault: false,
  runtimeModes: ["approval-required", "auto-accept-edits", "full-access"],
  planMode: true,
  options: [EFFORT],
  ...rest,
});
export const fakeModels: ReadonlyArray<ModelChoice> = [
  choice(model(claude, "claude-opus-5-5"), "Opus 5.5", "Claude", {
    isDefault: true,
    options: [EFFORT, FAST],
  }),
  choice(model(claude, "claude-sonnet-5-5"), "Sonnet 5.5", "Claude"),
  choice(model(claude, "claude-haiku-5-5"), "Haiku 5.5", "Claude", { options: [] }),
  choice(model(codex, "gpt-5.4"), "GPT-5.4", "Codex", { options: [EFFORT, FAST] }),
  choice(model(ProviderInstanceId.make("cursor"), "auto"), "Auto", "Cursor", {
    unavailable: "Cursor: Not signed in. Run `cursor-agent login` on homelab-dev.",
    options: [],
  }),
];

export const labelOf = (selection: ModelSelection) =>
  fakeModels.find((choice) => choice.selection.model === selection.model)?.label ?? selection.model;

export interface FakeEntry {
  readonly thread: FakeThread;
  row: ThreadRow;
  /** Rows of older history the server has not sent yet. */
  earlier: number;
}

const OPUS = model(claude, "claude-opus-5-5");
const GPT = model(codex, "gpt-5.4");

function entry(
  home: Project,
  id: string,
  title: string,
  minutesAgo: number,
  write: (thread: FakeThread) => void,
  row: Partial<ThreadRow> = {},
  selection = OPUS,
): FakeEntry {
  const threadId = ThreadId.make(id);
  const thread = new FakeThread(
    threadId,
    home.id,
    title,
    selection,
    FAKE_NOW - minutesAgo * MINUTE,
  );
  write(thread);
  const ref = { environmentId: home.environmentId, threadId };
  return {
    thread,
    earlier: 0,
    row: {
      ref,
      key: `${ref.environmentId}:${id}`,
      title,
      projectId: home.id,
      projectTitle: home.title,
      hostLabel: fakeHosts.find((host) => host.environmentId === home.environmentId)!.label,
      status: "ready",
      planReady: false,
      unread: false,
      woke: false,
      pinned: false,
      shelf: "active",
      snoozedUntil: null,
      terminalRunning: false,
      paused: false,
      cutOff: false,
      createdAt: FAKE_NOW - minutesAgo * MINUTE,
      pullRequest: null,
      unsent: false,
      hasDraft: false,
      branch: null,
      worktree: null,
      forkedFrom: null,
      model: selection,
      modelLabel: labelOf(selection),
      updatedAt: thread.now,
      usedAt: thread.now,
      runningSince: null,
      ...PLAIN,
      link: `http://127.0.0.1:3773/${ref.environmentId}/${id}`,
      ...row,
    },
  };
}

const TIMER_REPLY = `The drift came from restarting the interval on every resume. Each restart dropped the part of a second that had already passed.

- \`Timer\` now stores the **deadline** and derives the rest from it.
- Pausing keeps the exact remainder in milliseconds.

\`\`\`ts
export function remaining(timer: Timer, now: number) {
  return timer.pausedAt === null ? timer.deadline - now : timer.deadline - timer.pausedAt;
}
\`\`\`

| Case | Before | After |
| --- | ---: | ---: |
| 1 pause | 0.9 s | 0 ms |
| 12 pauses | 10.7 s | 0 ms |

All 48 tests pass.`;

export const STREAM_TEXT =
  "The restore is at 62 %. Two datasets are finished: `tank/media` and `tank/photos`. The third one, `tank/backup`, is slower because it holds many small files, about 1.4 million. At the current rate it needs another 25 minutes. I keep watching the log and compare the checksums when it is done. ";

export function fakeEntries(): Array<FakeEntry> {
  const { scoreboard, site, homelab } = fakeProjects;
  return [
    entry(
      scoreboard,
      "anzeige",
      "Größere Anzeige für 日本語 names 🥋",
      95,
      (t) =>
        t
          .ask("Names with umlauts and kanji are cut off on the display.")
          .search("measureText", ["src/display/name.ts", "src/display/fit.ts"])
          .read("src/display/fit.ts")
          .edit("src/display/fit.ts", "text.length * 0.6", "measureWidth(text)")
          .say(
            "Die Breite wird jetzt gemessen statt geschätzt. Geprüft mit **Jörg Müßiggänger**, 阿部 一二三, 高藤 直寿 und 👩‍👩‍👧‍👦.\n\n> Lange Namen werden erst verkleinert, dann mit … gekürzt.",
          )
          .finish(),
      { pinned: true },
    ),
    entry(
      scoreboard,
      "penalties",
      "Add keyboard control for penalties",
      12,
      (t) =>
        t
          .ask("Let the table official add shido with the keyboard.")
          .read("src/input/keys.ts")
          .edit(
            "src/input/keys.ts",
            "const keys = {};",
            'const keys = { s: "shido", h: "hansoku" };',
          )
          .say("The keys are in place. I want to run the display tests next.")
          .requestApproval(
            "pnpm --filter @scoreboard/display exec vitest run --reporter=dot src/input/keys.test.ts && git diff --stat",
            "Checks that the new keys do not clash with the timer.",
          ),
      { status: "approval", branch: "feat/penalty-keys" },
    ),
    entry(
      site,
      "calendar",
      "Which date format for the training calendar?",
      20,
      (t) =>
        t
          .ask("Build the training calendar page.")
          .read("src/pages/training.astro")
          .requestAnswer([
            {
              id: "format",
              header: "Date format",
              question: "How should training dates look?",
              options: [
                { label: "Di, 14.01.", description: "Short, as on the club's paper plan" },
                { label: "2027-01-14", description: "ISO, sorts well" },
                { label: "Dienstag, 14. Januar", description: "Long, best on phones" },
              ],
            },
            {
              id: "groups",
              header: "Groups",
              question: "Which groups get their own colour?",
              multiSelect: true,
              options: [
                { label: "Kinder", description: "U9 to U13" },
                { label: "Jugend", description: "U15 to U18" },
                { label: "Erwachsene", description: "18 and older" },
              ],
            },
          ]),
      { status: "input" },
      GPT,
    ),
    entry(
      homelab,
      "restore",
      "Watch the restore run",
      6,
      (t) =>
        t
          .ask("Restore the snapshot and watch it.")
          .command("zfs list -t snapshot tank/backup", "tank/backup@2026-12-28  1.2T")
          .command("tail -n 20 /var/log/restore.log", "tank/media done\ntank/photos done")
          .plansTasks(
            ["completed", "Check the snapshot"],
            ["running", "Watch the restore"],
            ["pending", "Compare the checksums"],
          )
          .say("", { streaming: true })
          .ask("When it is done, compare the checksums.", { queued: true }),
      { status: "working", terminalRunning: true, runningSince: FAKE_NOW - 6 * MINUTE },
    ),
    entry(
      homelab,
      "backup",
      "Nightly backup check fails on proxmox",
      44,
      (t) =>
        t
          .ask("Look at why the backup check exits 1.")
          .command(
            "systemctl status backup-check",
            "● backup-check.service - Nightly backup check\n   Active: failed (Result: exit-code)",
            3,
          )
          .command(
            "ssh proxmox pvesm status",
            "ssh: connect to host proxmox port 22: No route to host",
            255,
          )
          .say("Proxmox does not answer, so I cannot read the storage state.")
          .finish("failed"),
      { status: "failed", unread: true },
    ),
    entry(
      scoreboard,
      "golden-score",
      "Golden score timer drifts after a pause",
      31,
      (t) =>
        t
          .ask(
            "The golden score timer loses about a second every time the referee pauses. Find out why and fix it.",
          )
          .think("The interval is recreated on resume, so the elapsed part is lost.")
          .search("setInterval", ["src/timer/timer.ts"])
          .read("src/timer/timer.ts")
          .read("src/timer/timer.test.ts")
          .edit("src/timer/timer.ts", "setInterval(tick, 1000)", "schedule(deadline)")
          .command("pnpm test timer", "48 passed (1.2s)")
          .say(TIMER_REPLY)
          .finish(),
      { unread: true, branch: "fix/golden-score" },
    ),
    entry(
      homelab,
      "zfs",
      "Plan the switch to ZFS mirrors",
      3 * 24 * 60,
      (t) =>
        t
          .ask("Plan the migration to mirrored vdevs.")
          .plan(
            "# Move to mirrors\n\n1. Buy two more 8 TB disks\n2. Create `tank2` from two mirrors\n3. Send every dataset with `zfs send -R`\n4. Swap the names and keep the old pool for a week",
          )
          .say("The plan is ready. Snoozed until the disks arrive.")
          .finish(),
      { woke: true },
    ),
    entry(site, "members", "Move member list to server rendering", 180, (t) =>
      t
        .ask("Render the member list on the server.")
        .read("src/pages/members.astro")
        .edit("src/pages/members.astro", "<MemberList client:load />", "<MemberList />")
        .say("The list renders on the server and ships no script.")
        .finish()
        .wait(600)
        .ask("And keep the filter?")
        .say("Yes. The filter is a form now and works without JavaScript.")
        .finish(),
    ),
    longThread(),
    entry(
      site,
      "login",
      "Trainer-Login mit Passkeys prüfen",
      2 * 24 * 60,
      (t) =>
        t
          .ask("Können sich die Trainer mit Passkeys anmelden?")
          .say(
            "Ja, mit Safari 16, Chrome 108 und neuer. Für ältere Geräte bleibt der Link per E-Mail.",
          )
          .finish(),
      { shelf: "snoozed", snoozedUntil: FAKE_NOW + 3 * DAY },
    ),
    entry(
      homelab,
      "deploy",
      "Drop the old deploy script",
      6 * 24 * 60,
      (t) => t.ask("Remove deploy.sh, nothing calls it.").say("Removed.").finish(),
      { shelf: "settled" },
      GPT,
    ),
  ];
}

/** Settled long ago: the server holds these back until someone asks for them. */
/** What the laptop has when it is alone: nothing open, and 61 threads that are settled. */
export const fakeLaptop = {
  host: {
    ...fakeHosts[1]!,
    local: true,
    phase: "connected" as const,
    problem: null,
    retryAt: null,
    lastContact: null,
  },
  project: project(LAPTOP, "notes", "/home/mathis/notes"),
  entries: (): ReadonlyArray<FakeEntry> => [
    entry(
      fakeLaptop.project,
      "travel",
      "Collect the travel times to the tournaments",
      9 * 24 * 60,
      (t) => t.ask("How long do we drive to each tournament?").say("The table is done.").finish(),
      { shelf: "settled" },
    ),
  ],
};

export const fakeOlderEntries = (only?: Project): Array<FakeEntry> =>
  Array.from({ length: 60 }, (_, index) =>
    entry(
      only ?? (index % 2 === 0 ? fakeProjects.scoreboard : fakeProjects.site),
      `older-${index + 1}`,
      `Finished task ${index + 1}`,
      (20 + index) * 24 * 60,
      (t) =>
        t
          .ask(`Do task ${index + 1} from the club's list.`)
          .say(index === 41 ? "Done. The tatami plan now fits on one A3 page." : "Done.")
          .finish(),
      { shelf: "settled" },
    ),
  );

const LONG_MESSAGES = 200;

function longThread(): FakeEntry {
  const long = entry(fakeProjects.homelab, "alerts", "Refactor the alert rules", 26 * 60, (t) => {
    for (let index = 1; index <= LONG_MESSAGES / 2; index += 1) {
      t.ask(`Move alert group ${index} into its own file.`);
      if (index % 5 === 0) t.command(`promtool check rules rules/group-${index}.yml`, "SUCCESS");
      t.say(`Group ${index} is in \`rules/group-${index}.yml\` and passes the check.`).finish();
    }
  });
  long.earlier = long.thread.projection.visibleTurnItems.length - 40;
  return long;
}
