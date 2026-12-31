/** What real Claude and Codex threads hold and the recordings never did. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import type { Request } from "../../client/types.ts";
import { loadPieces } from "./pieces.ts";
import { at, createScene, entry } from "./scene.ts";
import * as asks from "./scenes-asks.ts";

const you = entry("message", "20:50", { from: "you", text: "Add a label" });
const tool = (
  label: string,
  own: Parameters<typeof entry<"tool">>[2] extends infer O ? Partial<O> : never = {},
) => entry("tool", "20:51", { label, startedAt: at("20:51"), endedAt: at("20:52"), ...own });

it("knows the command of Codex again without its shell and folder", async () => {
  const command = "sed -n '1,9p' a.js && cat package.json";
  const asked = `/usr/bin/zsh -lc "${command}"\ncwd /home/mathis/x`;
  const row = tool(asked.replace("\n", " "), { state: "running", endedAt: null });
  const scene = createScene([you, row], {
    thread: { running: true, requests: [asks.approvalRequest({ detail: asked })] },
    row: { status: "approval" },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.text().match(/package\.json/gu)).toHaveLength(1);
  // What is asked for stands there in full.
  expect(test.screen.text()).toContain("/usr/bin/zsh -lc \"sed -n '1,9p' a.js");
  await test.play("n");
  await test.pass(750);
  scene.change({ requests: [] }, [
    you,
    tool(command, { state: "failed" }),
    entry("notice", "20:52", { text: `Declined: ${asked.replace("\n", " ")}` }),
  ]);
  await test.pass(100);
  expect(test.screen.text()).toContain("You declined sed -n");
  expect(test.screen.text()).not.toContain("Declined: ");
});

it("leaves the shell around a command of Codex out while it runs", async () => {
  const now = { state: "running", startedAt: at("20:51"), endedAt: null } as const;
  const scene = createScene(
    [
      you,
      tool("sleep", now),
      entry("subagent", "20:51", { label: "A", progress: "/usr/bin/zsh -lc 'wc -l src…", ...now }),
      entry("subagent", "20:51", {
        label: "B",
        progress: String.raw`bash -lc "wc \"a b\""`,
        ...now,
      }),
    ],
    {
      thread: { running: true },
      details: { sleep: String.raw`$ /usr/bin/zsh -lc 'sleep 5; echo '\''hi'\'''` },
    },
  );
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  const text = test.screen.text();
  expect(text).toContain("Running sleep 5; echo 'hi'");
  expect(text).toContain("wc -l src…");
  expect(text).toContain('wc "a b"');
  expect(text).not.toContain("sh -lc");
});

it("leaves out the agent's own names for asking, and what was allowed", async () => {
  const scene = createScene([
    you,
    tool("AskUserQuestion", { action: "other" }),
    entry("notice", "20:52", { text: "Approved for this session: npm test" }),
    entry("message", "20:52", { text: "Done." }),
  ]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("Done.");
  expect(test.screen.text()).not.toMatch(/AskUserQuestion|Approved/u);
});

it("says that a change cannot be read before it is made, and since when it waits", async () => {
  const scene = createScene([you], {
    thread: { running: true },
    row: { updatedAt: at("20:10") },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({
    requests: [
      asks.approvalRequest({ title: "Change these files?", detail: "src/a.js", reason: null }),
    ],
  });
  await test.pass(400);
  expect(test.screen.text()).toContain("T3 does not show the change before it is made.");
  expect(test.screen.text()).toContain("Waiting for you, now");
});

it("shows the change that an approval is about where T3 knows it", async () => {
  const patch = "--- a/src/a.js\n+++ b/src/a.js\n@@ -1,1 +1,1 @@\n-old words\n+new words";
  const scene = createScene([you], {
    thread: {
      running: true,
      requests: [
        asks.approvalRequest({
          title: "Change these files?",
          detail: "src/a.js",
          about: "file-change",
        }),
      ],
    },
  });
  const client = {
    ...scene.client,
    open: (ref: Parameters<typeof scene.client.open>[0]) => ({
      ...scene.client.open(ref),
      proposedChange: async () => ({ ok: true as const, patch }),
    }),
  };
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.text()).toContain("new words");
  expect(test.screen.text()).not.toContain("T3 does not show");
});

it("counts a refusal only in the group it belongs to", async () => {
  const group = (startedAt: number, endedAt: number, label: string) =>
    entry("work", "20:51", { label, startedAt, endedAt });
  const request = asks.approvalRequest({ id: RuntimeRequestId.make("late") });
  const scene = createScene([you], { thread: { running: true } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({ requests: [request] });
  const now = test.app.clock.now();
  await test.pass(30_000);
  await test.play("<tab>");
  await test.play("n");
  await test.pass(750);
  const later = test.app.clock.now();
  scene.change({ requests: [] }, [
    you,
    // While it works only this page knows it. Afterwards T3 counts by itself.
    { ...group(now, later, "Tried to run 1 command"), state: "running" } as typeof you,
    group(later, later, "Used 1 tool"),
  ]);
  await test.pass(100);
  expect(test.screen.text()).toContain("Tried to run 1 command, 1 declined");
  expect(test.screen.text()).not.toContain("Used 1 tool, ");
});

it("says that a restart stopped a turn, not the person", async () => {
  const text = "Cancelled because the server restarted before the provider work completed.";
  const notice = entry("notice", "21:07", { text });
  const fold = entry("fold", "20:51", { label: "You stopped after 15m 51s" });
  const scene = createScene([you, { head: fold, rows: [tool("inside")] }, notice]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("▸ Stopped by a restart of T3 Code after 15m 51s");
  expect(test.screen.text()).not.toContain("You stopped");
  expect(test.screen.text()).not.toContain("Cancelled because");
  await test.play("Later<ctrl+r>");
  await test.pass(100);
  expect(scene.calls).toContain("send Go on. send");
  expect(test.screen.text()).toContain("❯ Later");
  // It had done nothing yet, so there is nothing to fold.
  scene.change({}, [you, notice]);
  await test.pass(100);
  expect(test.screen.text()).toMatch(/Stopped by a restart of T3 Code after \d+m/u);
  expect(test.screen.text()).not.toContain("Cancelled because");
});

it("closes the turn again that it opened to show its agents", async () => {
  const agents = { active: 1, total: 1 };
  const fold = entry("fold", "20:51", { label: "Working", agents });
  const scene = createScene([you, { head: fold, rows: [tool("inside")] }], {
    thread: { running: true },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("inside");
  const done = { ...fold, label: "Worked for 6s", revision: 9 } as typeof fold;
  scene.change({ running: false }, [you, { head: done, rows: [tool("inside")] }]);
  await test.pass(100);
  expect(test.screen.text()).toContain("▸ Worked for 6s");
  expect(test.screen.text()).not.toContain("inside");
});

it("runs a command of the agent that is typed in full with one Enter", async () => {
  const scene = createScene([you]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "/compact");
  await test.pass(100);
  await test.play("<enter>");
  await test.pass(100);
  expect(scene.calls).toContain("send /compact send");
});

it("reads an agent that takes no messages, and stops it there", async () => {
  const running = tool("sleep 30", { state: "running", endedAt: null });
  const scene = createScene([you, running]);
  const parent = scene.client.overview.get().threads[1]!.ref;
  scene.change({ parent: { ref: parent, title: "Parent", kind: "subagent", readOnly: true } });
  const stopped: Array<string> = [];
  const self = scene.client.overview.get().threads[0]!.ref;
  const agent = {
    key: "self",
    depth: 0,
    label: "Child",
    model: "Haiku 5.5",
    state: "running" as const,
    progress: null,
    thread: self,
    elsewhere: null,
    startedAt: at("20:51"),
    endedAt: null,
    canStop: true,
  };
  const state = { loading: false, agents: [agent], working: 1 };
  const test = createTestApp({
    client: {
      ...scene.client,
      agents: () => ({
        get: () => state,
        subscribe: () => () => {},
        stop: async (key) => {
          stopped.push(key);
          return { ok: true };
        },
        close: () => {},
      }),
    },
  });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("● Working");
  expect(test.screen.row(23)).toContain("Tab write");
  await test.play("<ctrl+c><ctrl+c>");
  await test.pass(100);
  expect(stopped).toEqual(["self"]);
});

it("says of a command that was stopped that it did not run", async () => {
  const scene = createScene([
    you,
    entry("work", "20:51", {
      label: "Read 1 file and ran 1 command",
      stopped: 1,
      startedAt: at("20:51"),
      endedAt: at("20:52"),
    }),
  ]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("Read 1 file, 1 stopped");
});

it("answers an approval from the empty box, and says how", async () => {
  const scene = createScene([you], { thread: { running: true } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({ requests: [asks.approvalRequest()] });
  await test.pass(1_100);
  expect(test.screen.row(23)).toContain("y Enter allow   n Enter decline");
  await test.play("y<enter>");
  await test.pass(100);
  expect(scene.calls).toContain("decide accept");
});

it("puts a file before a thread when it is called like that", async () => {
  const scene = createScene([you]);
  const items = [
    { id: "thread:1", kind: "thread" as const, label: "Read the log", description: "", insert: "" },
    { id: "file:x.ts", kind: "file" as const, label: "x.ts", description: "", insert: "" },
    {
      id: "file:README.md",
      kind: "file" as const,
      label: "README.md",
      description: "",
      insert: "",
    },
  ];
  const suggester = {
    get: () => ({
      text: "@READ",
      cursor: 5,
      at: { start: 0, end: 5, query: "READ" },
      items,
      pending: false,
      problem: null,
    }),
    subscribe: () => () => {},
    update: () => {},
    close: () => {},
  };
  const test = createTestApp({ client: { ...scene.client, suggest: () => suggester } });
  await test.play(scene.keys, "@READ");
  const row = (label: string) => test.screen.find(label)!.y;
  expect(row("README.md")).toBeLessThan(row("Read the log"));
  expect(row("Read the log")).toBeLessThan(row("x.ts"));
});

const question = (own: { readonly freeText: boolean; readonly dismissible: boolean }): Request => ({
  kind: "question",
  id: RuntimeRequestId.make("tea"),
  blocked: null,
  dismissible: own.dismissible,
  questions: [
    {
      id: "0",
      header: "Drink",
      text: "Tea or coffee?",
      options: ["Tea", "Coffee"].map((label) => ({ value: label, label, description: "" })),
      multiple: false,
      freeText: own.freeText,
      required: true,
    },
  ],
});

it.each([
  [true, true, "Enter answers with these words", /^answer .*water please/u],
  [false, true, "Enter dismisses the question and sends this", /^send water please/u],
])(
  "says what own words do to a question (free text %s, can be dismissed %s)",
  async (freeText, dismissible, says, call) => {
    const scene = createScene([you], {
      thread: { running: true, requests: [question({ freeText, dismissible })] },
    });
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await test.pass(1_100);
    await test.play("<tab>", "water please");
    expect(test.screen.text()).toContain(says);
    await test.play("<enter>");
    await test.pass(100);
    expect(scene.calls.some((each) => call.test(each))).toBe(true);
    expect(scene.calls.includes("dismiss")).toBe(!freeText && dismissible);
  },
);

it.each([
  [["steer", "queue"] as const, "sends this to the agent", /^send water please.*steer/u],
  [["queue"] as const, "puts this in line", /^send water please.*queue/u],
])(
  "puts no words in line for a question that only takes its own answers (%s)",
  async (deliveries, other, call) => {
    const scene = createScene([you], {
      thread: {
        running: true,
        deliveries,
        requests: [question({ freeText: false, dismissible: false })],
      },
    });
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await test.pass(1_100);
    await test.play("<tab>");
    expect(test.screen.text()).toContain("Tab leads to the answers");
    await test.play("water please");
    expect(test.screen.text()).toContain("This question only takes its own answers: Tab leads to");
    await test.play("<enter>");
    await test.pass(500);
    expect(test.screen.text()).toContain("Nothing was sent.");
    expect(test.screen.text().replace(/\s+/gu, " ")).toContain(`^S ${other}.`);
    expect(test.screen.text()).toContain("❯ water please");
    expect(scene.calls.filter((each) => /^(?:send|answer)/u.test(each))).toEqual([]);
    await test.play("<ctrl+s>");
    await test.pass(100);
    expect(scene.calls.filter((each) => call.test(each))).toHaveLength(1);
    // An answer written out is that answer.
    await test.play("coffee");
    expect(test.screen.text()).toContain("Enter answers: Coffee");
    await test.play("<enter>");
    await test.pass(100);
    expect(scene.calls.some((each) => /^answer .*Coffee/u.test(each))).toBe(true);
  },
);

it("dismisses a question with x and from the commands, or says why not", async () => {
  for (const keys of [["x"], ["<ctrl+k>dismiss the question<enter>"]]) {
    for (const dismissible of [true, false]) {
      const scene = createScene([you], {
        thread: { running: true, requests: [question({ freeText: true, dismissible })] },
      });
      const test = createTestApp({ client: scene.client });
      await test.play(scene.keys);
      await test.pass(1_100);
      await test.play(...keys);
      await test.pass(750);
      expect(scene.calls.includes("dismiss")).toBe(dismissible);
      if (!dismissible) expect(test.screen.text()).toContain("This question needs an answer.");
    }
  }
});

it("says what stops, and that queued messages wait", async () => {
  const scene = createScene([you, entry("queued", "20:51", { text: "Later" })], {
    thread: { running: true },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<ctrl+c>");
  expect(test.screen.row(23)).toContain("Stop this turn and pause 1 queued message? ^C again");
});

it("runs our own command although a skill speaks of the same word", async () => {
  const scene = createScene([you]);
  const skill = {
    id: "skill:openai-docs",
    kind: "skill" as const,
    label: "$openai-docs",
    description: "Which model to use",
    insert: "$openai-docs ",
  };
  const suggester = {
    get: () => ({
      text: "/model",
      cursor: 6,
      at: { start: 0, end: 6, query: "model" },
      items: [skill],
      pending: false,
      problem: null,
    }),
    subscribe: () => () => {},
    update: () => {},
    close: () => {},
  };
  const test = createTestApp({ client: { ...scene.client, suggest: () => suggester } });
  await test.play(scene.keys, "/model", "<enter>");
  expect(test.screen.text()).toContain("Options for this thread");
});

it("keeps a group together around what became of an approval", async () => {
  const call = (label: string, own: Partial<Parameters<typeof tool>[1]> = {}) =>
    tool(label, { grouped: true, ...own });
  const scene = createScene(
    [
      you,
      {
        head: entry("work", "20:51", {
          label: "Running sleep 20",
          open: true,
          state: "running",
          startedAt: at("20:51"),
          endedAt: null,
        }),
        rows: [
          call("date"),
          entry("notice", "20:51", { text: "Approved: date" }),
          call("uname"),
          call("sleep 20", { state: "running", endedAt: null }),
        ],
      },
    ],
    { thread: { running: true } },
  );
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(100);
  const { y } = test.screen.find("Ran 2 commands, running 1 command")!;
  expect(test.screen.row(y + 1)).toContain("date");
  expect(test.screen.row(y + 2)).toContain("uname");
  expect(test.screen.row(y + 3)).toContain("sleep 20");
});

it("says where a thread went, opens it there and sends nothing here", async () => {
  const scene = createScene([you, entry("message", "20:51", { text: "Done." })]);
  const there = scene.client.overview.get().threads[1]!.ref;
  scene.change({ handOff: { state: "moved", machine: "nas", ref: there, problem: null } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("This thread is on nas now");
  expect(test.screen.row(23)).toContain("Enter open on nas");
  await test.play("go on", "<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("Nothing was sent, because this thread is on nas now.");
  expect(test.screen.text()).toContain("^R opens it there.");
  expect(test.screen.text()).not.toContain("tries again");
  expect(test.screen.text()).toContain("❯ go on");
  await test.play("<ctrl+s>", "<ctrl+r>");
  await test.pass(100);
  expect(scene.calls.filter((call) => call.startsWith("send"))).toEqual([]);
  expect(test.app.page().thread!()).toEqual(there);
});

it("says how to reach a machine that this terminal does not know", async () => {
  const scene = createScene([you]);
  const ref = {
    ...scene.client.overview.get().threads[1]!.ref,
    environmentId: "elsewhere" as never,
  };
  scene.change({ handOff: { state: "moved", machine: "laptop", ref, problem: null } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "go on", "<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("“Pair with a machine” connects it.");
  expect(scene.calls.filter((call) => call.startsWith("send"))).toEqual([]);
});

it("names a project by its name, and sends its folder", async () => {
  const scene = createScene([you]);
  const id = "project:6f1c2b:0d9e";
  const item = { id, kind: "project" as const, label: "scoreboard", description: "" };
  const suggester = {
    get: () => ({
      text: "@scoreboard",
      cursor: 11,
      at: { start: 0, end: 11, query: "scoreboard" },
      items: [{ ...item, insert: "[scoreboard](/home/mathis/Projects/scoreboard) " }],
      pending: false,
      problem: null,
    }),
    subscribe: () => () => {},
    update: () => {},
    close: () => {},
  };
  const test = createTestApp({ client: { ...scene.client, suggest: () => suggester } });
  await loadPieces();
  await test.play(scene.keys, "@scoreboard", "<tab>");
  expect(test.screen.text()).toContain("❯ @scoreboard");
  await test.play("<escape>", "<tab>", "tidy up", "<enter>");
  const sent = scene.calls.find((call) => call.startsWith("send"));
  expect(sent).toContain("[scoreboard](/home/mathis/Projects/scoreboard)");
  expect(`${test.screen.text()}${sent}`).not.toMatch(/6f1c2b|0d9e/u);
});

it("shows a command that waits for permission only in its request, also where T3 has cut it", async () => {
  const command = `ssh backup 'for set in media photos; do zfs list -o name tank/$set | sort | tail -n 1 | xargs -I{} zfs send -R {} | ssh vault zfs receive -F vault/$set; done' && echo "every dataset arrived"`;
  const work = entry("work", "20:51", {
    label: `${command.slice(0, 157)}...`,
    state: "running",
    startedAt: at("20:51"),
    endedAt: null,
  });
  const requests = ["git push", command].map((detail, index) =>
    asks.approvalRequest({ detail, id: RuntimeRequestId.make(`ask-${index}`) }),
  );
  const scene = createScene([you, work], { thread: { running: true, requests } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("$ git push");
  expect(test.screen.text()).not.toMatch(/ssh backup/iu);
});
