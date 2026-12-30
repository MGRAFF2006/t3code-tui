import { expect, it } from "vite-plus/test";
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

it("makes a task, and keeps what was filled in when the form is closed", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "G", "<enter>");
  await test.play("<enter>", "Read the news<enter>");
  await test.play("<escape>", "<enter>");
  expect(test.screen.text()).toContain("Read the news");
  await test.play("<down><enter>", "What is new?<enter>");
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
  await test.play("R");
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
