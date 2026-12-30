// oxlint-disable effecttsgo/node-builtin-import -- a small program stands in for the editor
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const OPEN = "<ctrl+k>workflows<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/runs-${columns}x${rows}.txt`);
  await test.play("<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/run-${columns}x${rows}.txt`);
});

it("answers a question, and asks why where the workflow wants to know", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "i", "3", "<enter>");
  expect(test.screen.text()).toContain("Write the reason.");
  await test.play("Not worth it<enter>");
  expect(test.screen.text()).toContain("Answered: Stop.");
  expect(test.screen.text()).not.toContain("1 needs you, ");
});

it("lets a paused run go on, and cancels only after a yes", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "j", "m", "go on<enter>");
  expect(test.screen.text()).toContain("Check of 2026-12-29 goes on.");
  await test.play("x", "n");
  expect(test.screen.text()).not.toContain("is cancelled.");
  await test.play("x", "y");
  expect(test.screen.text()).toContain("is cancelled.");
});

it.each([
  [60, 15],
  [80, 24],
] as const)(
  "says where the first one goes at %ix%i, with an example to copy",
  async (columns, rows) => {
    const fake = createFakeClient();
    const client: typeof fake = {
      ...fake,
      workflowDefinitions: async (...where) => {
        const found = await fake.workflowDefinitions(...where);
        return found.ok ? { ...found, files: [] } : found;
      },
      workflows: (environmentId) => {
        const all = fake.workflows(environmentId);
        return { ...all, get: () => ({ ...all.get(), runs: [], workflows: [] }) };
      },
    };
    const test = createTestApp({ size: [columns, rows], client });
    await test.play(OPEN);
    await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/none-${columns}x${rows}.txt`);
    await test.play("m", "example<enter>");
    expect(test.screen.text()).toContain("Example copied.");
  },
);

describe("the files that define workflows", () => {
  const before = process.env.EDITOR;
  let folder = "";
  beforeEach(() => {
    folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-editor-"));
  });
  afterEach(() => {
    NodeFS.rmSync(folder, { recursive: true });
    if (before === undefined) delete process.env.EDITOR;
    else process.env.EDITOR = before;
  });
  const editor = (script: string) => {
    const path = NodePath.join(folder, "edit");
    NodeFS.writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    delete process.env.VISUAL;
    process.env.EDITOR = path;
  };
  const machineOf = (test: TestApp) =>
    test.app.overview().hosts.find(({ phase }) => phase === "connected")!.environmentId;
  const sourceOf = async (test: TestApp, name: string) => {
    const found = await test.client.workflowDefinitions(machineOf(test));
    return found.ok ? (found.files.find((file) => file.name === name)?.source ?? null) : null;
  };
  const shows = (test: TestApp, text: string) =>
    expect
      .poll(async () => {
        await test.pass(0);
        return test.screen.text();
      })
      .toContain(text);
  /** The bar on hello.ts. */
  const start = async (client = createFakeClient(), file?: TestApp["file"]) => {
    const test = createTestApp({ size: [100, 40], client, ...(file && { file }) });
    await test.play(OPEN, "G", "<up><up>");
    await test.pass(500);
    expect(test.screen.text()).toMatch(/▎ +hello\.ts/u);
    return test;
  };

  it("are saved through T3's check, and ^Z brings the old text back the same way", async () => {
    const test = await start();
    const old = await sourceOf(test, "hello.ts");
    editor('echo "// mine" >> "$1"');
    await test.play("<enter>");
    await shows(test, "hello.ts is saved and in use. ^Z undoes");
    expect(await sourceOf(test, "hello.ts")).toBe(`${old}// mine\n`);
    await test.play("<ctrl+z>");
    expect(await sourceOf(test, "hello.ts")).toBe(old);
  });

  it("stay as they are when T3 refuses the text, which is kept for the next start", async () => {
    const client = createFakeClient();
    const test = await start(client);
    const old = await sourceOf(test, "hello.ts");
    editor('echo "// BROKEN" >> "$1"');
    await test.play("<enter>");
    await shows(test, "hello.ts was not saved");
    expect(test.screen.text()).toContain("Line 3: Unexpected token.");
    await test.play("n");
    expect(test.screen.text()).toContain("Your text is kept. Enter goes on with it");
    expect(await sourceOf(test, "hello.ts")).toBe(old);

    const next = await start(client, test.file);
    expect(next.screen.text()).toContain("not saved yet");
    editor('grep -v BROKEN "$1" > "$1.new"; echo "// good" >> "$1.new"; mv "$1.new" "$1"');
    await next.play("<enter>");
    await shows(next, "is saved and in use");
    expect(await sourceOf(next, "hello.ts")).toBe(`${old}// good\n`);
  });

  it("show a text of somebody else before it is loaded", async () => {
    const client = createFakeClient();
    const saved = vi.spyOn(client, "saveWorkflowDefinition");
    const test = await start(client);
    const old = (await sourceOf(test, "hello.ts"))!;
    client.fake.changeWorkflowBehind(machineOf(test), "hello.ts", `// foreign\n${old}`);
    // It changed after the page was read, and again while the editor was open.
    const read = client.workflowDefinitions;
    let reads = 0;
    client.workflowDefinitions = async (machine) => {
      reads += 1;
      if (reads === 2) client.fake.changeWorkflowBehind(machine, "hello.ts", `// again\n${old}`);
      return read(machine);
    };
    editor('echo "// mine" >> "$1"');
    await test.play("<enter>");
    await shows(test, "was changed while you edited it");
    expect(saved).not.toHaveBeenCalled();
    await test.play("4");
    expect(test.screen.text()).toContain("// again");
    await test.play("<escape>", "1");
    await shows(test, "hello.ts is saved and in use.");
    expect(test.screen.text()).not.toContain("^Z undoes");
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("are deleted with the name of what goes, and come back", async () => {
    const test = await start();
    const old = await sourceOf(test, "hello.ts");
    await test.play("x");
    expect(test.screen.text()).toContain("The workflow hello goes with it");
    await test.play("n");
    expect(await sourceOf(test, "hello.ts")).toBe(old);
    await test.play("x", "y");
    expect(test.screen.text()).toContain("hello.ts is deleted. ^Z undoes");
    expect(await sourceOf(test, "hello.ts")).toBeNull();
    await test.play("<ctrl+z>");
    expect(await sourceOf(test, "hello.ts")).toBe(old);
  });

  it("begin with an example of their own name", async () => {
    const test = await start();
    editor("exit 0");
    await test.play("G", "<enter>", "release<enter>");
    await shows(test, "there is no new file");
    editor('echo "// mine" >> "$1"');
    await test.play("G", "<enter>", "release<enter>");
    await shows(test, "release.ts is saved and in use");
    expect(await sourceOf(test, "release.ts")).toContain('"release"');
  });
});
