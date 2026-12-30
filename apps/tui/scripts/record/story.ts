/** What the recording shows: made-up projects, threads and what the agent in them says. Nothing in it is real. */
export type Step =
  | { readonly say: string }
  | { readonly wait: number }
  | {
      readonly run: string;
      readonly output?: string;
      readonly ms?: number;
      readonly ask?: true;
      readonly fails?: true;
    }
  /** Really changes the file, so that the diff is one. */
  | { readonly edit: string; readonly from: string; readonly to: string }
  | { readonly read: string }
  | { readonly question: string; readonly header: string; readonly options: ReadonlyArray<string> };

export interface Thread {
  readonly project: string;
  readonly title: string;
  readonly message: string;
  readonly steps: ReadonlyArray<Step>;
  /** When it was. Left out: it is started last and still waits for an answer. */
  readonly hoursAgo?: number;
  readonly settled?: true;
}

const CLOCK = `import { useCallback, useState } from "react";

/** The match clock counts down. It stands still between matte and hajime. */
export function useMatchClock(limit: number) {
  const [startedAt, setStartedAt] = useState(() => performance.now());
  const [pausedAt, setPausedAt] = useState<number | null>(null);

  const now = pausedAt ?? performance.now();
  const left = Math.max(0, limit - (now - startedAt));

  const matte = useCallback(() => setPausedAt(performance.now()), []);
  const hajime = useCallback(() => {
    setStartedAt((start) => start + (performance.now() - (pausedAt ?? 0)));
    setPausedAt(null);
  }, [pausedAt]);

  return { left, running: pausedAt === null, matte, hajime };
}
`;
const DISPLAY = `import { formatTime } from "../clock/formatTime";
import type { Match } from "../match";

export function MainDisplay({ match }: { match: Match }) {
  return (
    <main className="display">
      <Side player={match.white} />
      <time className="clock">{formatTime(match.left)}</time>
      <Side player={match.blue} />
      {match.goldenScore && <p className="golden">Golden Score</p>}
    </main>
  );
}
`;

export const PROJECTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  scoreboard: {
    "README.md": "# Scoreboard\n\nClock, scores and penalties for judo competitions.\n",
    "src/clock/useMatchClock.ts": CLOCK,
    "src/clock/formatTime.ts": `export function formatTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return \`\${Math.floor(seconds / 60)}:\${String(seconds % 60).padStart(2, "0")}\`;
}
`,
    "src/display/MainDisplay.tsx": DISPLAY,
    "src/display/display.css": ".clock {\n  font-size: 38vh;\n}\n.golden {\n  font-size: 9vh;\n}\n",
    "src/match.ts": `export interface Match {
  readonly white: string;
  readonly blue: string;
  readonly left: number;
  readonly goldenScore: boolean;
  readonly goldenTime: number;
}
`,
  },
  "judo-club-site": {
    "README.md": "# Club website\n\nTraining times, news and the member area.\n",
    "src/members.ts": "export const members = [];\n",
  },
  homelab: {
    "README.md": "# Homelab\n\nBackups, storage and monitoring.\n",
    "backup/check.sh": "#!/bin/sh\nrestic check --read-data-subset=5%\n",
  },
};

export const THREADS: ReadonlyArray<Thread> = [
  {
    project: "scoreboard",
    title: "Golden score timer drifts after a pause",
    message:
      "Nach einer Pause läuft die Golden-Score-Uhr falsch weiter, up to a second off. Find out why and fix it.",
    hoursAgo: 2,
    steps: [
      { read: "src/clock/useMatchClock.ts" },
      { run: "vp test run src/clock", output: "12 passed", ms: 900 },
      {
        say: "The drift came from counting ticks: the browser sends fewer of them while the tab is in the background. The clock now stores **when it started** and works out the rest from that.\n\n| Case | Before | After |\n| --- | --- | --- |\n| Pause of 5 s | +0.4 s | 0.0 s |\n| Tab in background | +1.1 s | 0.0 s |\n| Golden score, 3 pauses | +0.9 s | 0.0 s |\n",
      },
    ],
  },
  {
    project: "scoreboard",
    title: "Größere Anzeige für 日本語 names",
    message: "Names with umlauts and kanji are cut off on the display.",
    hoursAgo: 4,
    steps: [
      { read: "src/display/display.css" },
      { say: "Long names now shrink until they fit, and kanji keep their full height." },
    ],
  },
  {
    project: "judo-club-site",
    title: "Move member list to server rendering",
    message: "Render the member list on the server.",
    hoursAgo: 7,
    steps: [
      { read: "src/members.ts" },
      { say: "The list is rendered on the server now. The page shows 0.8 s earlier on a phone." },
    ],
  },
  {
    project: "homelab",
    title: "Plan the switch to ZFS mirrors",
    message: "We have six disks in one RAID-Z2. What would the move to mirrors look like?",
    hoursAgo: 26,
    steps: [
      {
        run: "zpool status tank",
        output: "  pool: tank\n state: ONLINE\nerrors: No known data errors",
      },
      {
        say: "Three mirrors of two disks each. You lose a third of the space and gain two things:\n\n- A resilver only reads one disk, so it takes about two hours and not eleven.\n- The pool grows by two disks at a time.\n\nThe old pool stays readable until every dataset has arrived, so each step can be taken back.",
      },
    ],
  },
  {
    project: "homelab",
    title: "Refactor the alert rules",
    message: "One file per service for the alert rules, please.",
    hoursAgo: 30,
    steps: [{ say: "Every service has its own file now. The rules themselves did not change." }],
  },
  {
    project: "judo-club-site",
    title: "Kontaktformular: Spam-Schutz ohne Captcha",
    message: "Das Kontaktformular bekommt zu viel Spam. Bitte ohne Captcha lösen.",
    hoursAgo: 52,
    steps: [
      {
        say: "Ein verstecktes Feld und eine Mindestzeit von drei Sekunden halten fast alles ab. Besucher merken davon nichts.",
      },
    ],
  },
  {
    project: "scoreboard",
    title: "Fix the flaky test in the bracket generator",
    message: "The bracket test fails about once in twenty runs.",
    hoursAgo: 75,
    settled: true,
    steps: [{ say: "The order of equal seeds was random. It follows the start number now." }],
  },
  {
    project: "homelab",
    title: "Renew the wildcard certificate",
    message: "The certificate runs out next week.",
    hoursAgo: 98,
    settled: true,
    steps: [{ say: "Renewed, and a timer does it from now on." }],
  },
  {
    project: "scoreboard",
    title: "Which sound for the end of a match?",
    message: "Play a sound when the time is up.",
    steps: [
      { read: "src/clock/useMatchClock.ts" },
      { say: "The clock can play one at zero now. Which one is yours to decide." },
      {
        question: "Which sound should end the match?",
        header: "Sound",
        options: ["A long horn", "A short gong", "The bell of the old scoreboard"],
      },
      { say: "Good, the horn it is. " },
      { run: "vp test run src/clock", output: "13 passed", ms: 1200 },
      { say: "It plays once when the time is up, and never during a pause." },
    ],
  },
  {
    project: "homelab",
    title: "Nightly backup check fails on the NAS",
    message: "The backup check has failed for two nights. Find out why.",
    steps: [
      { read: "backup/check.sh" },
      {
        say: "The check stops at a lock that a crashed run left behind three days ago. Nothing else uses the repository now, so the lock can go.",
      },
      {
        run: "restic -r /mnt/backup/nas unlock && restic -r /mnt/backup/nas check --read-data-subset=5%",
        output: "successfully removed 1 locks\nno errors were found",
        ask: true,
        ms: 1500,
      },
      { say: "The lock is gone and the check passes again. No data was damaged." },
    ],
  },
];

/** Only for a still picture, after the film: one more that asks. */
export const LATER: ReadonlyArray<Thread> = [
  {
    project: "scoreboard",
    title: "Add keyboard control for penalties",
    message: "Let the table official add a shido with the keyboard.",
    steps: [
      {
        say: "`Shift+W` and `Shift+B` add a shido now. I would like to run all tests of the display.",
      },
      { run: "vp test run src/display --reporter=dot", output: "31 passed", ask: true },
      { say: "All of them pass." },
    ],
  },
];

/** What is typed in the film. The words decide what the agent plays. */
export const TYPED: ReadonlyArray<{ readonly when: RegExp; readonly steps: ReadonlyArray<Step> }> =
  [
    {
      when: /Seitenwechsel/u,
      steps: [
        { say: "Ich nehme den Seitenwechsel gleich mit dazu. " },
        { read: "src/match.ts" },
        {
          edit: "src/display/MainDisplay.tsx",
          from: `      <Side player={match.white} />
      <time className="clock">{formatTime(match.left)}</time>
      <Side player={match.blue} />
`,
          to: `      <Side player={match.swapped ? match.blue : match.white} />
      <time className="clock">
        {formatTime(match.goldenScore ? match.goldenTime : match.left)}
      </time>
      <Side player={match.swapped ? match.white : match.blue} />
`,
        },
        {
          edit: "src/match.ts",
          from: "  readonly goldenTime: number;\n",
          to: "  readonly goldenTime: number;\n  /** Blue stands at the left after the change of sides. */\n  readonly swapped: boolean;\n",
        },
        { run: "vp test run src/display --reporter=dot", output: "31 passed", ms: 900 },
        {
          say: "Fertig. Im Golden Score zeigt das große Display jetzt die laufende Zeit, und nach dem Seitenwechsel stehen Uhr und Namen richtig. 31 Tests sind grün.",
        },
      ],
    },
    {
      when: /Restzeit/u,
      steps: [
        { say: "Ich sehe mir zuerst an, was das große Display heute anzeigt. " },
        { read: "src/display/MainDisplay.tsx" },
        { read: "src/clock/useMatchClock.ts" },
        {
          say: 'Die Uhr läuft im Golden Score schon mit, nur das Display blendet sie aus. Ich zeige sie in derselben Größe wie die Hauptuhr:\n\n```tsx\n<time className="clock">\n  {formatTime(match.goldenScore ? match.goldenTime : match.left)}\n</time>\n```\n\nDanach prüfe ich, ob das bei **1280×720** noch passt, denn dort ist wenig Platz unter den Namen. ',
        },
        { run: "vp run display --size 1280x720", output: "ready", ms: 20_000 },
        { say: "Es passt." },
      ],
    },
  ];

export const stepsFor = (text: string): ReadonlyArray<Step> =>
  TYPED.find(({ when }) => when.test(text))?.steps ??
  [...THREADS, ...LATER].find(({ message }) => text.includes(message))?.steps ?? [{ say: "Done." }];
