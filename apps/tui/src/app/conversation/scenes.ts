/** The screens of the approved design as data, so that what is drawn can be held against them. */
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { at, behind, createScene, entry, type Scene, type Script } from "./scene.ts";

const WHY = `
\`\`\`ts
const now = pausedAt ?? performance.now();
return Math.max(0, limit - (now - startedAt));  // ms
\`\`\`

| Case | Before | After |
| --- | --- | --- |
| Pause of 5 s | +0.4 s | 0.0 s |
| Tab in background | +1.1 s | 0.0 s |
| Golden score, 3 pauses | +0.9 s | 0.0 s |
`;
export const you = (time: string, text: string, run: string) =>
  entry("message", time, { from: "you", text, run });
export const agent = (time: string, text: string, run: string) =>
  entry("message", time, { text, run });

const first = (): Script => [
  you("13:41", "Add a test for the hajime / matte buttons first, then we look at the clock.", "1"),
  behind(entry("fold", "13:42", { label: "Worked for 1m 20s", run: "1" })),
  agent(
    "13:42",
    "Done. The buttons are covered in `controls.test.ts`, both by mouse and by keyboard.",
    "1",
  ),
  entry("changes", "13:42", { files: 1, additions: 58, deletions: 0, run: "1" }),
  you(
    "14:02",
    "Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it. Leave the operator shortcuts as they are.",
    "2",
  ),
];
const finished = (): Script => [
  ...first(),
  behind(entry("fold", "14:05", { label: "Worked for 2m 31s", run: "2" })),
  agent(
    "14:05",
    `Fixed. The drift came from \`useMatchClock\`: it counted ticks, and the browser sends fewer of them while the tab is in the background. It now stores **when the clock started**:
${WHY}
All 41 clock tests pass, and the shortcuts are untouched.`,
    "2",
  ),
  entry("changes", "14:05", { files: 2, additions: 42, deletions: 11, run: "2" }),
];
export const working = { running: true, runningSince: at("20:57:46") };

/** Following a turn while the next message is being written. */
export const thread = (options: { readonly queued?: boolean } = {}): Scene =>
  createScene(
    [
      ...first(),
      behind(
        entry("work", "14:02", {
          label: "Read 6 files, ran 2 commands",
          startedAt: at("14:02"),
          endedAt: at("14:02:38"),
          run: "2",
        }),
      ),
      agent(
        "14:03",
        `The drift comes from \`useMatchClock\`. It counts ticks, and the browser sends fewer of them while the tab is in the background. I will store **when the clock started** and work out the rest from that:
${WHY}`,
        "2",
      ),
      behind(
        entry("work", "14:04", {
          label: "Running vp test run src/clock --reporter=dot",
          state: "running",
          startedAt: at("20:59:36"),
          endedAt: null,
          run: "2",
        }),
        entry("tool", "14:04", {
          action: "edit",
          label: "Edited src/clock/useMatchClock.ts",
          grouped: true,
          startedAt: at("14:04"),
          endedAt: at("14:04") + 200,
          run: "2",
        }),
        entry("tool", "14:04", {
          action: "edit",
          label: "Edited src/clock/useMatchClock.test.ts",
          grouped: true,
          startedAt: at("14:04"),
          endedAt: at("14:04") + 300,
          run: "2",
        }),
        entry("tool", "14:04", {
          label: "vp test run src/clock --reporter=dot",
          grouped: true,
          state: "running",
          startedAt: at("20:59:48"),
          endedAt: null,
          run: "2",
        }),
      ),
      ...(options.queued
        ? [
            entry("queued", "14:05", {
              text: "Danach bitte auch prüfen, ob die Shido-Anzeige nach dem Seitenwechsel stimmt.",
            }),
          ]
        : []),
    ],
    { thread: { ...working, deliveries: ["send", "steer", "queue", "restart"] } },
  );

/** Opened after being away: starts at the first unread line, nothing is running. */
export const reading = (): Scene =>
  createScene(finished(), { thread: { seenAt: at("14:02:30") }, row: { unread: true } });

/** One turn opened, with a call that failed. */
export const tools = (): Scene =>
  createScene(
    [
      you(
        "14:02",
        "Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it.",
        "2",
      ),
      behind(
        entry("fold", "14:05", { label: "Worked for 2m 31s", open: true, run: "2" }),
        behind(
          entry("work", "14:02", {
            label: "Read 6 files, ran 2 commands",
            open: true,
            startedAt: at("14:02"),
            endedAt: at("14:02:38"),
            run: "2",
          }),
          entry("thought", "14:02", {
            text: "The clock may depend on requestAnimationFrame",
            grouped: true,
            startedAt: at("14:02"),
            endedAt: at("14:02") + 6_100,
            run: "2",
          }),
          entry("tool", "14:02", {
            action: "read",
            label: "Read src/clock/useMatchClock.ts",
            grouped: true,
            startedAt: at("14:02"),
            endedAt: at("14:02") + 100,
            run: "2",
          }),
          entry("tool", "14:02", {
            action: "read",
            label: "Read src/clock/useMatchClock.test.ts and 4 more",
            grouped: true,
            startedAt: at("14:02"),
            endedAt: at("14:02") + 400,
            run: "2",
          }),
          entry("tool", "14:02", {
            label: "vp test run src/clock",
            state: "failed",
            grouped: true,
            startedAt: at("14:02"),
            endedAt: at("14:02:21"),
            run: "2",
          }),
          entry("tool", "14:02", {
            label: "git log --oneline -5 -- src/clock",
            grouped: true,
            startedAt: at("14:02"),
            endedAt: at("14:02") + 100,
            run: "2",
          }),
        ),
        agent(
          "14:03",
          "The drift comes from `useMatchClock`. I will store when the clock started.",
          "2",
        ),
        behind(
          entry("work", "14:04", {
            label: "Changed 2 files, ran 1 command",
            startedAt: at("14:04"),
            endedAt: at("14:04:52"),
            run: "2",
          }),
        ),
      ),
      agent("14:05", "Fixed. All 41 clock tests pass, and the shortcuts are untouched.", "2"),
      entry("changes", "14:05", { files: 2, additions: 42, deletions: 11, run: "2" }),
    ],
    {
      details: {
        "vp test run src/clock": [
          "$ vp test run src/clock",
          "",
          "FAIL  useMatchClock > keeps time over a pause",
          "expected 175000 to be 175412",
          ...Array.from({ length: 38 }, (_, index) => `    at clock.ts:${index + 1}:7`),
        ].join("\n"),
        "git log --oneline -5 -- src/clock":
          "$ git log --oneline -5 -- src/clock\n\n1c9a2 clock: count ticks",
        thought: "The clock may depend on requestAnimationFrame\nA hidden tab gets no frames.",
      },
    },
  );

/** The rarer things a conversation can hold. */
export const blocks = (): Scene => {
  const child = {
    environmentId: createScene([]).client.overview.get().threads[0]!.ref.environmentId,
    threadId: ThreadId.make("golden-score"),
  };
  return createScene(
    [
      you(
        "10:20",
        "Move the member list to server rendering. Split the work if that is faster.",
        "1",
      ),
      entry("tasks", "10:21", {
        run: "1",
        tasks: [
          { id: "1", text: "Read the list", status: "completed" },
          { id: "2", text: "Write the loader", status: "completed" },
          { id: "3", text: "Update the two pages that use the list", status: "running" },
          { id: "4", text: "Measure", status: "pending" },
        ],
      }),
      entry("subagent", "10:22", {
        label: "Rewrite the loader",
        state: "running",
        progress: "Reads the member table",
        thread: child,
        startedAt: at("20:55:50"),
        endedAt: null,
        run: "1",
      }),
      entry("subagent", "10:22", {
        label: "Check the search field",
        thread: child,
        startedAt: at("10:22"),
        endedAt: at("10:23:02"),
        run: "1",
      }),
      entry("subagent", "10:22", {
        label: "Measure the page weight",
        state: "failed",
        progress: "usage limit reached",
        startedAt: at("10:22"),
        endedAt: at("10:22:08"),
        run: "1",
      }),
      agent(
        "10:30",
        "The loader now reads all `members` in one query. Ein Mitglied ohne Verein bekommt „ohne Verein“ statt einer leeren Zelle.",
        "1",
      ),
      entry("error", "10:31", {
        text: "The agent stopped: the connection to Claude was lost.",
        hint: "Nothing is lost. Send a message to continue.",
        run: "1",
      }),
      entry("notice", "10:43", { text: "Context compacted", run: "1" }),
      entry("notice", "10:43", { text: "Which table is right?", more: true, run: "1" }),
      you("10:44", "Weiter bitte.", "2"),
      entry("thought", "10:44", {
        text: "The member type has two optional fields that the table does not handle yet, so I look at those first.",
        live: true,
        more: false,
        startedAt: at("20:59:51"),
        endedAt: null,
        run: "2",
      }),
    ],
    {
      thread: working,
      details: { notice: "Which table is right?\nThe one with the club's colours" },
    },
  );
};

/** After Stop: the queue waits, one message was refused. */
export const held = (): Scene =>
  createScene(
    [
      ...finished().slice(0, -1),
      entry("unconfirmed", "14:06", {
        text: "Zeig die Restzeit auch auf dem großen Display.",
        state: "uncertain",
      }),
      entry("queued", "14:07", { text: "Danach bitte die Shido-Anzeige prüfen." }),
      entry("queued", "14:08", { text: "Then update the changelog." }),
    ],
    { thread: { queuePaused: true, resumable: "queue" } },
  );

export const offline = (): Scene =>
  createScene([
    ...finished(),
    entry("unconfirmed", "14:06", {
      text: "Zeig die Restzeit auch auf dem großen Display.",
      state: "waiting",
    }),
  ]);

export const plan = (): Scene =>
  createScene(
    [
      you("15:10", "Plan the migration to mirrored vdevs.", "1"),
      behind(entry("fold", "15:12", { label: "Worked for 1m 40s", run: "1" })),
      entry("plan", "15:12", { title: "Move to mirrors", planId: "plan-1" as never, run: "1" }),
    ],
    {
      row: { planReady: true },
      details: {
        plan: "# Move to mirrors\n\n1. Buy two more 8 TB disks\n2. Create `tank2` from two mirrors\n3. Send every dataset with `zfs send -R`\n4. Swap the names and keep the old pool for a week",
      },
    },
  );

/** A new thread whose worktree is made ready. */
export const setup = (state: "running" | "failed" = "running"): Scene => {
  const failed = state === "failed";
  const own = {
    state,
    label: failed ? "The worktree could not be set up" : "Setting up the worktree",
    branch: "t3/clock-pause",
    startedAt: at("20:59:40"),
    endedAt: failed ? at("20:59:58") : null,
    problem: failed ? "The setup script ended with code 1. The agent has not started." : null,
    canCancel: !failed,
    canRetry: failed,
    stages: [
      {
        id: "checkout",
        label: "Check out files",
        state: "done" as const,
        startedAt: at("20:59:40"),
        endedAt: at("20:59:40") + 800,
        percent: null,
        output: "Preparing worktree",
      },
      {
        id: "script",
        label: "Run setup script",
        state,
        startedAt: at("20:59:41"),
        endedAt: failed ? at("20:59:58") : null,
        percent: failed ? null : 43,
        output: failed
          ? "Lockfile is up to date\nERR_PNPM_NO_SPACE  No space left on device\nCommand failed with exit code 1"
          : "Lockfile is up to date\nPackages: +412",
      },
      {
        id: "start",
        label: "Start the agent",
        state: "pending" as const,
        startedAt: null,
        endedAt: null,
        percent: null,
        output: null,
      },
    ],
  };
  return createScene(
    [
      you("20:59", "Zeig die Restzeit auch auf dem großen Display.", "1"),
      entry("setup", "20:59", { ...own, run: "1" }),
    ],
    { thread: { setup: own } },
  );
};
