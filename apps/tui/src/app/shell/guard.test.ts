import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { mouse } from "../../ui/testing.ts";
import { createTestApp } from "../testing.ts";
import type { Page } from "../types.ts";

const forgiving = (client = createFakeClient()) => {
  const noted: Array<unknown> = [];
  const test = createTestApp({
    client,
    note: (cause) => {
      noted.push(cause);
      return "~/last-crash.txt";
    },
  });
  return { test, noted };
};
const broken = new Error("broken");

it("stays on the page before when the next one cannot be opened, by key and by click", async () => {
  const client = createFakeClient();
  const { test, noted } = forgiving(client);
  const { open } = client;
  client.open = () => {
    throw broken;
  };
  const row = test.screen
    .text()
    .split("\n")
    .findIndex((line) => line.includes("Golden"));
  await test.play("<down><down><enter>");
  expect(test.screen.text().replace(/\s+/gu, " ")).toContain(
    "because of a mistake in this client. Why stands in ~/last-crash.txt",
  );
  expect(test.screen.row(0)).toContain("Threads");
  await test.send(mouse("press", 10, row));
  await test.send(mouse("release", 10, row));
  expect(noted).toEqual([broken, broken]);
  client.open = open;
  await test.play("<enter>");
  expect(test.screen.row(0)).not.toContain("Threads");
});

it("leaves a page that cannot be drawn, and lives through a timer that fails", async () => {
  const { test, noted } = forgiving();
  const page: Page = {
    key: "broken",
    title: () => ({ text: "Broken" }),
    places: () => ["read"],
    hints: () => [],
    status: () => ({ left: [], right: [] }),
    body: () => {
      throw broken;
    },
  };
  test.app.push(page);
  await test.pass(10);
  expect(test.app.page().key).toBe("threads");
  expect(test.screen.text()).toContain("mistake in this client");
  test.app.clock.later(5, () => {
    throw broken;
  });
  await test.pass(10);
  expect(noted).toEqual([broken, broken]);
});
