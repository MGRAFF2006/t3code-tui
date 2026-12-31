/** Files for the first message of a thread: how they come, stay with their text, and go. */
// oxlint-disable effecttsgo/node-builtin-import -- a file whose path is pasted
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished } from "vite-plus/test";
import type { Entry } from "../../client/types.ts";
import { soon } from "../testing-soon.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const PICTURE = "'/home/mathis/My Pictures/foto.png' ";
const paste = (test: TestApp, text: string) => test.send({ type: "paste", text });
const box = (test: TestApp) => {
  const rows = test.screen.text().split("\n");
  const first = rows.findLastIndex((row) => row.includes("❯ "));
  return rows
    .slice(first, -1)
    .map((row) => row.replace(/^.*❯ /u, "").trim())
    .join("\n")
    .trimEnd();
};
/** The first message of the thread that is open, with the names of its files. */
const sent = (test: TestApp) => {
  const ref = test.app.page().thread?.();
  if (!ref) throw new Error(`No thread was opened.\n${test.screen.text()}`);
  const first = test.client
    .open(ref)
    .get()
    .entries.find(
      (entry): entry is Extract<Entry, { kind: "message" }> => entry.kind === "message",
    );
  return { text: first?.text, files: first?.attachments.map(({ name }) => name) };
};
const draftOf = (test: TestApp, title: string) => {
  const project = test.app.overview().projects.find((each) => each.title === title)!;
  return test.client.newDraft(project.environmentId, project.id);
};
const namesIn = (test: TestApp, title: string) =>
  draftOf(test, title)
    .attachments.get()
    .map(({ name }) => name);

it("takes a pasted picture like an open thread, and sends it with the first message", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>Look at ");
  await paste(test, PICTURE);
  await test.play("please");
  expect(box(test)).toContain("Look at [Image 1: foto.png] please");
  await test.play("<ctrl+k>attach file<enter>");
  expect(test.screen.text()).toMatch(/^ Attach file ─/mu);
  await test.play("<escape>");
  await test.play("<ctrl+o>new worktree from fix<enter>", "<enter>");
  expect(sent(test)).toEqual({ text: "Look at  please", files: ["foto.png"] });
  await test.play("<escape><escape><ctrl+n>");
  expect(box(test)).toMatch(/^Ask anything/u);
});

it("starts with a picture alone, and without one that was taken out, which ^Z brings back", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>");
  await paste(test, PICTURE);
  await test.play("<backspace><backspace>");
  expect(box(test)).toMatch(/^Ask anything/u);
  await test.play("<ctrl+z><ctrl+z>");
  expect(box(test)).toContain("[Image 1: foto.png]");
  await test.play("<enter>");
  expect(sent(test).files).toEqual(["foto.png"]);

  await test.play("<escape><escape><ctrl+n>");
  await paste(test, PICTURE);
  await test.play("<backspace><backspace>Without<enter>");
  expect(sent(test)).toEqual({ text: "Without", files: [] });
});

it("keeps files with their text over Esc and a refused start", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>Fix ");
  await paste(test, PICTURE);
  await test.play("<escape>", "<ctrl+n>");
  expect(box(test)).toContain("Fix [Image 1: foto.png]");
  test.client.fake.failNext("startThread", "The branch is gone.");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("The branch is gone.");
  // The page adds a new line, so that what is typed now goes below.
  expect(box(test)).toBe("Fix\n[Image 1: foto.png]");
  await test.play("<enter>");
  expect(sent(test)).toEqual({ text: "Fix", files: ["foto.png"] });
});

it("takes files along to a project on another machine, where what waited there can be parted again", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n><ctrl+o>homelab<enter>There ");
  await paste(test, "/tmp/there.png");
  await test.play("<ctrl+o>scoreboard<enter>");
  expect(namesIn(test, "homelab")).toEqual([]);
  expect(namesIn(test, "scoreboard")).toEqual(["there.png"]);
  expect(box(test)).toContain("There [Image 1: there.png]");

  // Something else is begun in the first project, and this text comes on top of it.
  await draftOf(test, "homelab").attach({ path: "/tmp/waits.png" });
  await test.play("<ctrl+o>homelab<enter>");
  expect(box(test)).toContain("waits.png");
  expect(box(test)).toContain("There [Image 1: there.png]");
  await test.play("<ctrl+z>");
  expect(box(test)).not.toContain("waits.png");
  await test.play("<ctrl+o>scoreboard<enter><enter>");
  expect(sent(test).files).toEqual(["there.png"]);
  expect(namesIn(test, "homelab")).toEqual(["waits.png"]);
});

it("gives every model a file of its own", async () => {
  const test = createTestApp();
  const before = new Set(test.app.overview().threads.map(({ key }) => key));
  await test.play("<ctrl+n>Compare ");
  await paste(test, PICTURE);
  await test.play("<ctrl+k>send to several<enter>");
  await test.play("sonnet<enter>", "<escape>");
  expect(test.screen.text()).toMatch(/Models +2 of them/u);
  await test.play("<enter>");
  await test.pass(100);
  const threads = test.app.overview().threads.filter(({ key }) => !before.has(key));
  const ids = threads.flatMap(({ ref }) =>
    test.client
      .open(ref)
      .get()
      .entries.flatMap((entry) =>
        entry.kind === "message" ? entry.attachments.map(({ id }) => id) : [],
      ),
  );
  expect(threads.length).toBe(2);
  expect(new Set(ids).size).toBe(2);
});

it("offers the file behind a pasted path when the project is on another machine", async () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "new-files-"));
  onTestFinished(() => NodeFS.rmSync(folder, { recursive: true }));
  const path = NodePath.join(folder, "notiz.txt");
  NodeFS.writeFileSync(path, "x");
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+n><ctrl+o>homelab<enter>");
  await paste(test, path);
  await soon(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("This file is here, the agent on laptop. ^K attaches it");
  });
  await test.play("<ctrl+k><enter>");
  await soon(async () => {
    await test.pass(10);
    expect(box(test)).toMatch(/^\[File 1: notiz\.txt\]/u);
  });
});

it("says why a file did not get there, and tries again", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>");
  test.client.fake.failNext("upload", "homelab-dev has no room left.");
  await paste(test, PICTURE);
  await test.pass(50);
  expect(test.screen.text()).toContain("homelab-dev has no room left.");
  expect(test.screen.text()).toContain("^R upload again");
  await test.play("<ctrl+r>");
  expect(box(test)).toContain("[Image 1: foto.png]");
});
