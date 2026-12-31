/** Paths of files that lie here, pasted into a thread on another machine. */
// oxlint-disable effecttsgo/node-builtin-import -- the files whose paths are pasted
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { expect, it, onTestFinished } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";
import { filesIn } from "./pasted-files.ts";

/** `Two words.txt`, `it's.pdf`, `large.iso` with 51 MB that take no room, and the folder `plans`. */
function files() {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "pasted-"));
  onTestFinished(() => NodeFS.rmSync(folder, { recursive: true }));
  const at = (name: string) => NodePath.join(folder, name);
  for (const name of ["Two words.txt", "it's.pdf", "large.iso"])
    NodeFS.writeFileSync(at(name), "x");
  NodeFS.truncateSync(at("large.iso"), 51 * 1024 * 1024);
  NodeFS.mkdirSync(at("plans"));
  return at;
}

/** `alert rules` is on a machine that is away, `golden` on this computer. */
async function opened(thread: string, size: [number, number] = [120, 40]) {
  const test = createTestApp({ size });
  await test.play(`<ctrl+k>${thread}<enter>`);
  const sees = (words: string | RegExp) =>
    soon(async () => {
      await test.pass(10);
      expect(test.screen.text()).toMatch(words);
    });
  return { test, sees, paste: (text: string) => test.send({ type: "paste", text }) };
}

it("reads a path in every shape a terminal gives it, and nothing else", async () => {
  const at = files();
  const [one, other] = [at("Two words.txt"), at("it's.pdf")];
  const paths = async (text: string) => (await filesIn(text))?.map(({ path }) => path) ?? null;
  for (const text of [
    one,
    `${one} `,
    `'${one}' `,
    `"${one}"`,
    one.replaceAll(" ", "\\ "),
    NodeURL.pathToFileURL(one).href,
  ])
    expect(await paths(text), text).toEqual([one]);
  for (const text of [
    `'${one}' '${other.replace("'", "'\\''")}'`,
    `'${one}' '${other.replace("'", `'"'"'`)}'`,
    `${one}\n${other}\n`,
    `${NodeURL.pathToFileURL(one).href}\r\n${NodeURL.pathToFileURL(other).href}`.replace("\r", ""),
  ])
    expect(await paths(text), text).toEqual([one, other]);
  for (const text of ["", "look", `look at '${one}'`, `${one} ${at("gone.txt")}`, "Two words.txt"])
    expect(await paths(text), text).toBe(null);
  expect((await filesIn(`${at("plans")} ${at("large.iso")}`))?.map(({ kind }) => kind)).toEqual([
    "folder",
    "large",
  ]);
});

it("offers a file of this computer to an agent elsewhere, and attaches it in the place of its path", async () => {
  const { test, sees, paste } = await opened("alert rules");
  const path = files()("Two words.txt");
  await test.play("Read ");
  await paste(`'${path}'`);
  await sees("This file is here, the agent on laptop. ^K attaches it");
  expect(test.screen.text()).toContain(`Read '${path}'`);
  await test.play(" first");
  await test.play("<ctrl+k><enter>");
  await sees(/❯ Read \[File 1: Two words\.txt(?:, [^\]]*)?\] +first/u);
  expect(test.screen.text()).not.toContain("attaches it");
});

it("knows the same files again in every other shape, and takes the quotes away with the path", async () => {
  const at = files();
  const [one, other] = [at("Two words.txt"), at("it's.pdf")];
  const { test, sees, paste } = await opened("alert rules");
  const { draft } = test.client.open(test.app.page().thread!()!);
  const shapes = [
    `${one}\n${other}`,
    `'${one}' '${other.replace("'", "'\\''")}' `,
    `"${one}" "${other}"`,
    `${one.replaceAll(" ", "\\ ")} ${other.replace("'", "\\'")}`,
    [one, other].map((path) => NodeURL.pathToFileURL(path).href).join(" "),
  ];
  // Each one after each other one, also after itself.
  for (const shape of shapes.flatMap((first) => shapes.flatMap((second) => [first, second]))) {
    await paste(shape);
    await sees("These 2 files are here, the agent on laptop.");
    expect(test.screen.text()).not.toContain("These 4");
    await test.play("<ctrl+k><enter>");
    await sees("[File 2: it's.pdf");
    // Files have no text of their own, so nothing of a path is left.
    expect(draft.get().trim()).toBe("");
    expect(test.screen.text()).not.toContain("[File 3");
    await test.play("<ctrl+u><ctrl+u><ctrl+u>");
  }
});

it("says what goes and what does not, and leaves a path alone where the agent is here too", async () => {
  const at = files();
  const { test, sees, paste } = await opened("alert rules");
  await paste(`${at("plans")} `);
  await sees(/This folder is here, the agent on laptop\. Only files can be attached/u);
  await paste(at("Two words.txt"));
  await sees(/1 of these 2 is a file\. \^K attaches it/u);
  await test.play("<ctrl+u>");
  await paste(at("large.iso"));
  await sees(/large\.iso is larger than 50 MB and cannot be attached/u);

  const here = await opened("golden");
  await here.paste(at("Two words.txt"));
  await here.test.pass(300);
  expect(here.test.screen.text()).toContain("Two words.txt");
  expect(here.test.screen.text()).not.toMatch(/attaches|is here/u);
});
