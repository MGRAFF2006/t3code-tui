/** What the agent of `agent.ts` plays, one list of steps for each model. The turns of a thread start again after the last. */
export type Step =
  | { readonly say: string }
  | { readonly think: string }
  | { readonly wait: number }
  | {
      readonly run: string;
      readonly output?: string;
      readonly ms?: number;
      /** It asks before it runs. Neighbouring ones with `ask` ask at the same time. */
      readonly ask?: true;
      readonly fails?: true;
    }
  /** A finished plan in Markdown, which the person can carry out. */
  | { readonly plan: string }
  | {
      readonly tasks: ReadonlyArray<
        readonly [text: string, status: "pending" | "in_progress" | "completed"]
      >;
    }
  /** Questions as a JSON schema, one for each property. */
  | {
      readonly title: string;
      readonly form: Readonly<Record<string, object>>;
      readonly required: ReadonlyArray<string>;
    }
  /** A tool of T3 itself, as a real agent would call it. */
  | { readonly tool: string; readonly input: Readonly<Record<string, unknown>> }
  | { readonly suggest: ReadonlyArray<string> }
  /** The turn ends with this error of the provider. */
  | { readonly error: string };

export interface Scenario {
  readonly id: string;
  readonly name: string;
  readonly turns: ReadonlyArray<ReadonlyArray<Step>>;
  /** Its turns do not begin again. T3 wakes a thread whose agents ended, and that must not start more of them. */
  readonly once?: boolean;
}

export const COMMANDS = [
  { name: "compact", description: "Shortens the conversation so far", input: null },
  {
    name: "review",
    description: "Looks through the changes of a branch",
    input: { hint: "branch" },
  },
  { name: "init", description: "Writes a first AGENTS.md", input: null },
  { name: "cost", description: "What this conversation has used", input: null },
] as const;

const PLAN = `# Move to mirrors

1. Buy two more 8 TB disks
2. Create \`tank2\` from two mirrors
3. Send every dataset with \`zfs send -R\`
4. Swap the names and keep the old pool for a week

The old pool stays readable until the last step, so every step can be taken back.`;

const OUTPUT = Array.from(
  { length: 24 },
  (_, index) => `ok ${index} src/timer/case${index}.test.ts 日本 passed in ${index * 3} ms`,
).join("\n");
/** What an agent does over and over: thinks, writes, runs something. About six seconds. */
const round = (index: number): ReadonlyArray<Step> => [
  { think: `Round ${index}: what is next?` },
  {
    say: `## Round ${index}\n\nThe timer stores the end of the bout and not the rest, so a pause can never add an error. Umlauts äöü and 日本語 stay aligned.\n\n- first \`src/timer${index}.ts\`\n- then the **display**\n\n\`\`\`ts\nexport const at${index} = (now: number) => end - now;\n\`\`\`\n\n`,
  },
  { run: `bun test round-${index}`, output: OUTPUT, ms: 1_500 },
  { wait: 1_500 },
];
const rounds = (count: number) => Array.from({ length: count }, (_, index) => round(index)).flat();

export const SCENARIOS: ReadonlyArray<Scenario> = [
  // The first two are for bench/day.py.
  { id: "busy", name: "Works for half an hour", turns: [rounds(400)] },
  { id: "short", name: "Works for some seconds", turns: [rounds(2)] },
  {
    id: "plan",
    name: "Plan ready",
    turns: [
      [
        { think: "Two mirrors instead of one RAID-Z2, with the pool readable all the time." },
        {
          run: "zpool status tank",
          output: "  pool: tank\n state: ONLINE\nerrors: No known data errors",
        },
        { say: "The pool is healthy. This is how I would move it." },
        { plan: PLAN },
      ],
      [
        { say: "Then I begin with the disks. " },
        { run: "lsblk -o NAME,SIZE", output: "sda 8T\nsdb 8T" },
        { say: "Both new disks are there." },
      ],
    ],
  },
  {
    id: "approvals",
    name: "Several approvals",
    turns: [
      [
        { say: "I need three things for that, and they do not depend on each other." },
        {
          run: "pnpm --filter @scoreboard/display exec vitest run --reporter=dot",
          output: "48 passed",
          ask: true,
        },
        {
          run: "git push origin feat/penalty-keys",
          output: "To github.com:judo/scoreboard",
          ask: true,
        },
        {
          run: `ssh backup 'for set in media photos documents; do zfs list -H -t snapshot -o name tank/$set | sort | tail -n 1 | xargs -I{} zfs send -R {} | ssh vault zfs receive -F vault/$set; done' && echo "every dataset arrived" && ssh vault 'zfs list -t snapshot -o name,used,creation -s creation | tail -n 20'`,
          output: "every dataset arrived",
          ask: true,
        },
        { say: "All three are through." },
      ],
    ],
  },
  {
    id: "agents",
    name: "Agents that can be stopped",
    once: true,
    turns: [
      [
        { say: "Two agents of T3 do this next to each other." },
        {
          tool: "delegate_task",
          input: {
            title: "Watch the restore",
            task: "Watch the restore until it is done.",
            target: { providerInstanceId: "<instance>", model: "slow" },
          },
        },
        {
          tool: "delegate_task",
          input: {
            title: "Check the display",
            task: "Run the display tests.",
            target: { providerInstanceId: "<instance>", model: "approvals" },
          },
        },
        { say: "Both are on their way. The second one will have questions." },
      ],
    ],
  },
  {
    id: "asks-once",
    name: "Asks once, then goes on",
    turns: [
      [
        { run: "date", output: "Wed Dec 30 09:34:38 CET 2026", ask: true },
        { run: "uname", output: "Linux" },
        { run: "sleep 20", ms: 20_000 },
        { say: "Done." },
      ],
    ],
  },
  {
    id: "slow",
    name: "Works for ten minutes",
    turns: [
      [
        { say: "I watch it and say when something changes." },
        ...Array.from({ length: 60 }, (_, index): Step => ({
          run: `tail -n 1 /var/log/restore.log # ${index + 1}`,
          output: `tank/backup ${index + 1} of 60`,
          ms: 10_000,
        })),
        { say: "Everything is back." },
      ],
    ],
  },
  {
    id: "secret",
    name: "Asks for a secret",
    turns: [
      [
        { say: "For that I need to get into the NAS." },
        {
          tool: "request_secret",
          input: {
            label: "Password of the NAS",
            reason: "To read its disk health over SSH.",
            placeholder: "admin@nas",
            delivery: "file",
          },
        },
        { say: "Thanks. The disks are healthy." },
      ],
      [
        {
          tool: "request_secret",
          input: {
            label: "Sign in to the registry",
            reason: "To push the image.",
            delivery: "file",
            fields: [
              { name: "user", label: "User name", secret: false },
              { name: "token", label: "Token" },
            ],
          },
        },
        { say: "The image is pushed." },
      ],
    ],
  },
  {
    id: "form",
    name: "Asks three things",
    turns: [
      [
        { say: "Before I begin, three questions." },
        {
          title: "How should the scoreboard look?",
          form: {
            name: { type: "string", title: "Name", description: "What should it be called?" },
            parts: {
              type: "array",
              title: "Parts",
              description: "Which parts should it show?",
              items: { type: "string", enum: ["Clock", "Penalties", "Next fight"] },
            },
            color: {
              type: "string",
              title: "Colour",
              description: "Which colour, if it matters?",
              enum: ["Blue", "White"],
            },
          },
          required: ["name", "parts"],
        },
        { say: "Then I begin with that." },
      ],
    ],
  },
  {
    id: "failing",
    name: "Fails, then works",
    turns: [
      [
        { say: "I look at the log first." },
        {
          run: "journalctl -u backup -n 40",
          output: "backup.service: Main process exited, status=3",
          fails: true,
        },
        { error: "The connection to the model was lost." },
      ],
      [{ say: "This time it worked. The backup is fine." }],
    ],
  },
  {
    id: "suggestions",
    name: "Suggests what is next",
    turns: [
      [
        { say: "The keys are in place and the tests pass." },
        { suggest: ["Commit it", "Add the keys to the manual", "Show them on the display too"] },
      ],
    ],
  },
  {
    id: "visual",
    name: "Shows a page",
    turns: [
      [
        { say: "I draw it." },
        {
          tool: "html_render",
          input: {
            title: "Snapshots by day",
            height: 160,
            html: "<!doctype html><html><body><h1>Snapshots by day</h1><svg width='300' height='60'><rect width='120' height='20'/><rect y='30' width='200' height='20'/></svg></body></html>",
          },
        },
        { say: "Sunday is the longest." },
      ],
    ],
  },
];
