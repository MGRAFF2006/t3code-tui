import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const OPEN = "<ctrl+k>scheduled tasks<enter>";
const machineOf = (test: TestApp) =>
  test.app.overview().hosts.find(({ phase }) => phase === "connected")!.environmentId;
const tasksIn = (test: TestApp) => test.client.scheduledTasks(machineOf(test)).get().tasks;

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN, "j");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/tasks-${columns}x${rows}.txt`);
  await test.play("<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/task-${columns}x${rows}.txt`);
});

it("shows every time on the clock of the machine, and says which one that is", async () => {
  const fake = createFakeClient();
  const client: typeof fake = {
    ...fake,
    scheduledTasks: (environmentId) => {
      const all = fake.scheduledTasks(environmentId);
      return { ...all, get: () => ({ ...all.get(), timeZone: "America/New_York" }) };
    },
  };
  const test = createTestApp({ client, size: [120, 40] });
  const [first] = tasksIn(test);
  const nextRunAt = Date.parse("2026-12-30T11:30:00Z");
  await test.client.scheduledTasks(machineOf(test)).change(first!.id, {
    schedule: { type: "once", runAt: "2026-12-30T11:30:00Z" },
  });
  Object.assign(tasksIn(test)[0]!, { nextRunAt });
  await test.play(OPEN);
  expect(test.screen.text()).toContain("Times are those of America/New_York");
  expect(test.screen.text()).toMatch(/Once, 2026-12-30 06:30 +Tomorrow 06:30/u);
});

it("makes a task, and keeps what was filled in when the form is closed", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "G", "<enter>");
  await test.play("<down><enter>", "Read the news<enter>");
  await test.play("<escape>", "<enter>");
  expect(test.screen.text()).toContain("Read the news");
  await test.play("<down><down><enter>", "What is new?<enter>");
  await test.play("<down><enter>", "<ctrl+a>", "soon<enter>");
  expect(test.screen.text()).toContain("Write it like daily 06:30");
  await test.play("<ctrl+a>", "weekdays 7:15<enter>", "<up><up><up><pagedown><pagedown><enter>");
  expect(test.screen.text()).toContain("Read the news is set up.");
  expect(tasksIn(test).at(-1)).toMatchObject({
    title: "Read the news",
    prompt: "What is new?",
    when: "Weekdays at 07:15",
  });
});

it("changes, pauses, runs and deletes one", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "<down><down><enter>", "<ctrl+a>", "every 2 hours<enter>");
  expect(tasksIn(test)[0]).toMatchObject({ when: "Every 2 hours", runs: 41 });
  await test.play("<escape>", "m", "pause<enter>");
  expect(tasksIn(test)[0]?.paused).toBe(true);
  await test.play("m", "run it now<enter>");
  expect(tasksIn(test)[0]).toMatchObject({ state: "running", runs: 42 });
  await test.play("x", "<enter>");
  expect(tasksIn(test)).toHaveLength(4);
  await test.play("y");
  expect(tasksIn(test)).toHaveLength(3);
});

it("shows what was sent to an address, and never the secret of its signature", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "jj", "m", "sent to it<enter>", "<enter>");
  expect(test.screen.text()).toContain('"dataset": "tank/backup"');
  await test.play("<escape>", "m", "who may<enter>", "1", "made-up");
  expect(test.screen.text()).not.toContain("made-up");
  await test.play("<enter>");
  expect(tasksIn(test)[2]?.webhook?.signed).toBe(true);
});

it("never lets a webhook task lose its rules by another time", async () => {
  const test = createTestApp({ size: [120, 40] });
  const id = tasksIn(test)[2]!.id;
  const schedule = {
    type: "webhook",
    signature: null,
    maxDeliveryAgeMinutes: 30,
    dedupe: { replayKey: "{{body.id}}" },
    filters: [{ path: "body.state", op: "equals", value: "failed" }],
  } as const;
  await test.client.scheduledTasks(machineOf(test)).change(id, { schedule });
  await test.play(OPEN, "jj", "<enter>", "<down><down><enter>", "<ctrl+a>", "daily 9:00<enter>");
  expect(test.screen.text()).toContain("Make a new task for a time.");
  await test.play("<ctrl+a>", "webhook<enter>");
  expect(tasksIn(test)[2]?.schedule).toEqual(schedule);
});

it("takes the project of the folder it was started in, or that of the open thread", async () => {
  const folder = createTestApp()
    .app.overview()
    .projects.find(({ title }) => title === "scoreboard")!.path;
  const project = async (steps: string) => {
    const test = createTestApp({ size: [120, 40], folder });
    await test.play(steps, OPEN, "G", "<enter>");
    return /Project +(\S+)/u.exec(test.screen.text())?.[1];
  };
  expect(await project("")).toBe("scoreboard");
  expect(await project("<ctrl+k>training calendar<enter>")).toBe("judo-club-site");
});

it("shows the address of a webhook task and who may call it, and does not offer to run it", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "jj");
  expect(test.screen.text()).toContain("/api/hooks/••••");
  expect(test.screen.text()).not.toContain("3f9c1e7a2b");
  await test.play("l");
  expect(test.screen.text()).toContain("/api/hooks/3f9c1e7a2b");
  await test.pass(5_000);
  expect(test.screen.text()).not.toContain("3f9c1e7a2b");
  await test.play("c");
  expect(test.screen.text()).toContain("The whole address, with its key, copied.");
  await test.play("m", "run it now<enter>");
  expect(test.screen.text()).toContain("only a call there starts it");
  await test.play("<escape>", "<enter>");
  expect(test.screen.text()).toContain("everybody who knows the address");
  expect(test.screen.text()).not.toContain("3f9c1e7a2b");
  await test.play("<pagedown><pagedown><up><up><up><up><enter>");
  expect(test.screen.text()).toContain("Everybody who knows the address  ✓");
});

it("leaves the bar on its row when tasks come and go above it, and begins with the first task", async () => {
  const fake = createFakeClient();
  let loading = true;
  const client: typeof fake = {
    ...fake,
    scheduledTasks: (environmentId) => {
      const all = fake.scheduledTasks(environmentId);
      return {
        ...all,
        get: () => (loading ? { ...all.get(), loading, tasks: [] } : all.get()),
      };
    },
  };
  const test = createTestApp({ client, size: [80, 24] });
  await test.play(OPEN);
  expect(test.screen.text()).not.toContain("New task");
  loading = false;
  test.app.redraw();
  await test.pass(500);
  expect(test.screen.text()).toMatch(/▎.*Look at the backups/u);
  await test.play("jj");
  const [first] = tasksIn(test);
  await test.client.scheduledTasks(machineOf(test)).remove(first!.id);
  await test.pass(500);
  expect(test.screen.text()).toMatch(/▎.*Backup alerts/u);
});

it("sets filters and the key of duplicates for a webhook, and takes them away again", async () => {
  const test = createTestApp({ size: [120, 40] });
  const rules = () => {
    const { schedule } = tasksIn(test)[2]!;
    return schedule.type === "webhook" ? [schedule.filters, schedule.dedupe] : null;
  };
  await test.play(OPEN, "jj", "<enter>");
  const go = async (...steps: ReadonlyArray<string>) => {
    await test.play("<pagedown><pagedown>", ...steps);
  };
  await go("<up><up><up><enter>", "action = opened<enter>");
  expect(test.screen.text()).toContain("The part begins with body");
  await test.play("<ctrl+u>body.action in opened, reopened<enter>");
  expect(rules()?.[0]).toEqual([{ path: "body.action", op: "in", value: ["opened", "reopened"] }]);
  expect(test.screen.text()).toContain("with body.action in opened, reopened");
  await go("<up><up><enter>", "delivery<enter>");
  expect(test.screen.text()).toContain("It needs a part of the request");
  await test.play("<ctrl+u>{{headers.x-github-delivery}}<enter>");
  expect(rules()?.[1]).toEqual({ replayKey: "{{headers.x-github-delivery}}" });
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/webhook-120x40.txt");
  await go("<up><enter>", "{{body.id}}<enter>");
  await go("<up><enter>", "<ctrl+u>5<enter>");
  expect(test.screen.text()).toContain("Write seconds from 10 to 3600.");
  await test.play("<ctrl+u>60<enter>");
  expect(rules()?.[1]).toEqual({
    replayKey: "{{headers.x-github-delivery}}",
    coalesceKey: "{{body.id}}",
    coalesceWindowSeconds: 60,
  });
  await go("<enter>", "2h<enter>");
  expect(test.screen.text()).toContain("skipped after 2 hours");
  await go("<enter>", "<ctrl+u><enter>");
  expect(tasksIn(test)[2]!.schedule).toMatchObject({ maxDeliveryAgeMinutes: null });
  await go("<up><up><enter>", "<ctrl+u><enter>");
  await go("<up><up><enter>", "<ctrl+u><enter>");
  await go("<up><up><up><up><enter>", "<ctrl+u><enter>");
  expect(rules()).toEqual([[], { coalesceWindowSeconds: 60 }]);
});
