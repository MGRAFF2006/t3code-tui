/** The rule of the mouse in docs/design.md: a click does what Enter does, unless that changes something at once. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../client/fake.ts";
import { createTestApp } from "./testing.ts";

const open = async (command: string, client = createFakeClient()) => {
  const test = createTestApp({ size: [120, 40], client });
  await test.play(`<ctrl+k>${command}<enter>`);
  await test.pass(100);
  const click = async (text: string) => {
    const at = test.screen.find(text)!;
    expect(at, text).not.toBeNull();
    test.screen.click(at.x, at.y);
    await test.pass(100);
  };
  return { ...test, click };
};

it.each([
  ["projects", "Add project", "A folder, a new name"],
  ["tools", "Add server", "New server for"],
])("one click in %s opens", async (page, row, opened) => {
  const test = await open(page);
  await test.click(row);
  expect(test.app.isFree()).toBe(false);
  expect(test.screen.text()).toContain(opened);
});

it("brings an archived thread back only with the second click", async () => {
  const client = createFakeClient();
  const thread = client.overview.get().threads.find(({ title }) => title.startsWith("Golden"))!;
  await client.archiveThread(thread.ref);
  const test = await open("archived threads", client);
  const isBack = () => test.app.rowOf(thread.ref) !== null;
  test.app.toList();
  await test.pass(1);
  await test.click("Golden");
  expect(isBack()).toBe(false);
  await test.click("Golden");
  expect(isBack()).toBe(true);
});

it("turns a switch with the second click, and never with the one that brings the keys over", async () => {
  const test = await open("settings");
  const row = () =>
    test.screen
      .text()
      .split("\n")
      .find((line) => line.includes("Large pictures"))!;
  const before = row().replace("▎", " ");
  const isAsBefore = () => row().replace("▎", " ") === before;
  await test.click("Large pictures");
  expect(isAsBefore()).toBe(true);
  test.app.toList();
  await test.pass(1);
  await test.click("Large pictures");
  expect(isAsBefore()).toBe(true);
  await test.click("Large pictures");
  expect(isAsBefore()).toBe(false);
  // Another row opens a choice, so one click is enough there.
  await test.click("Tool calls");
  expect(test.app.isFree()).toBe(false);
});
