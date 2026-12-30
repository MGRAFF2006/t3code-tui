/** Speaking into a message, with a stand-in for the microphone. */
// oxlint-disable effecttsgo/node-builtin-import -- a small program stands in for the microphone
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { settingsFile } from "../settings.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { clearRecordings } from "./recorder.ts";
import { readWords } from "./settings.ts";

const path = process.env.PATH;
/** It is the first that is asked, on every system. */
function microphone(script: string): void {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-voice-"));
  for (const name of ["parecord", "rec"])
    NodeFS.writeFileSync(NodePath.join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${folder}:${path}`;
}
for (const name of ["SSH_CONNECTION", "SSH_TTY"]) delete process.env[name];
function speaker(script: string): string {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-voice-"));
  NodeFS.writeFileSync(NodePath.join(folder, "mpv"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${folder}:${path}`;
  return folder;
}
const SOUND = "while :; do head -c 6400 /dev/zero | tr '\\0' 'A' || exit 1; sleep 0.02; done";
afterEach(() => {
  process.env.PATH = path;
});
const open = () => {
  const file = settingsFile(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-kept-")));
  const client = createFakeClient();
  const transcribe = vi.spyOn(client, "transcribe");
  const test = createTestApp({ client, file, size: [120, 40] });
  const files = () => {
    const folder = NodePath.join(NodePath.dirname(file.kept.folder!), "voice");
    return NodeFS.existsSync(folder)
      ? NodeFS.readdirSync(folder).map((name) => NodePath.join(folder, name))
      : [];
  };
  return { test, transcribe, files, file };
};
const begin = async (test: TestApp) => {
  await test.play("<enter>", "<ctrl+k>dictate<enter>");
  await test.pass(0);
};
const text = (test: TestApp) => () => {
  test.app.redraw();
  test.screen.advance(100);
  return test.screen.text();
};

it("asks where the voice goes first, shows that it records, and writes what was said without sending it", async () => {
  microphone(SOUND);
  const { test, transcribe, files } = open();
  const [, laptop] = test.app.overview().hosts;
  test.client.fake.reconnect(laptop!.environmentId);
  await test.pass(100);
  await begin(test);
  expect(test.screen.text()).toContain("To homelab-dev, turned into text there");
  expect(test.screen.text()).toContain("Where does what you say on homelab-dev go?");
  expect(test.screen.text()).toContain("“Speech settings” in ^K changes it");
  expect(test.screen.text()).toMatch(/To OpenAI in the cloud +on the account of your key/u);
  expect(files()).toEqual([]);
  await test.play("<enter>");
  await expect.poll(text(test)).toMatch(/● Recording 0:0[1-9]/u);
  expect(test.screen.text()).toContain("To homelab-dev, turned into text there.");
  const [file] = files();
  expect(NodeFS.statSync(file!).mode & 0o777).toBe(0o600);
  expect(test.screen.text()).toContain("t Enter Esc done   x throw away");
  await test.play("<enter>");
  await expect.poll(text(test)).toContain("Move the golden score timer");
  expect(transcribe).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ path: file, place: "local", language: "auto" }),
  );
  expect(files()).toEqual([]);
  expect(test.screen.text()).toContain("Nothing is sent yet.");
});

it("sends nothing that was thrown away, and keeps what could not be turned into text", async () => {
  microphone(SOUND);
  const { test, transcribe, files, file } = open();
  await begin(test);
  await test.play("<enter>");
  await expect.poll(text(test)).toContain("● Recording");
  await test.play("x");
  expect(transcribe).not.toHaveBeenCalled();
  expect(files()).toEqual([]);

  test.client.fake.failNext("voice.transcribe", "The model is gone.");
  await test.play("<ctrl+k>dictate<enter>");
  await expect.poll(text(test)).toContain("● Recording");
  await test.play("<escape>");
  await expect.poll(text(test)).toContain("The model is gone. The recording is still here.");
  expect(files()).toHaveLength(1);
  clearRecordings(file.kept);
  expect(files()).toHaveLength(1);
  await test.play("<ctrl+r>");
  await expect.poll(text(test)).toContain("Move the golden score timer");
  expect(files()).toEqual([]);
});

it("says so when no program brings sound", async () => {
  microphone("exit 1");
  process.env.PATH = process.env.PATH!.split(":")[0];
  const { test, files } = open();
  await begin(test);
  await test.play("<enter>");
  await expect.poll(text(test)).toContain("No microphone could be opened.");
  expect(files()).toEqual([]);
});

it("reads an answer aloud after the question where it goes, and ^C stops that before anything else", async () => {
  const folder = speaker('echo "$@" > "$(dirname "$0")/options"; cat > "$(dirname "$0")/sound"');
  const { test } = open();
  await test.play("<enter>", "<ctrl+k>read aloud<enter>");
  await test.pass(0);
  expect(test.screen.text()).toContain("To ElevenLabs in the cloud");
  expect(test.screen.text()).toMatch(/turned into speech there +after a download/u);
  await test.play("eleven<enter>");
  const sound = NodePath.join(folder, "sound");
  await expect
    .poll(() => NodeFS.existsSync(sound) && NodeFS.statSync(sound).size)
    .toBeGreaterThan(0);
  expect(NodeFS.readFileSync(NodePath.join(folder, "options"), "utf8")).toContain("--no-config");
  await expect.poll(text(test)).not.toContain("Reading aloud");

  speaker("cat > /dev/null; sleep 60");
  await test.play("<ctrl+k>read aloud<enter>");
  await expect.poll(text(test)).toContain("Reading aloud   ^C stops");
  await test.play("<ctrl+c>");
  await expect.poll(text(test)).not.toContain("Reading aloud");
  expect(test.screen.text()).not.toContain("^C again");
});

it("says in the settings what it said before the first time, and keeps one's own words", async () => {
  const { test, file } = open();
  await test.play("<enter>", "<ctrl+k>speech settings<enter>");
  await test.pass(0);
  expect(test.screen.text()).toMatch(/What you say goes +asked before the first time/u);
  await test.play("<enter>", "openai<enter>");
  expect(test.screen.text()).toMatch(/What you say goes +to OpenAI in the cloud/u);
  await test.play("<down><down><enter>", "Wazaari: was sari, wasari<enter>");
  expect(test.screen.text()).toMatch(/Your words +1 word/u);
  expect(file.kept.read("voice")).toContain('"aliases":["was sari","wasari"]');
  expect(readWords("Ippon\n\n : x\nJCH: J C H")).toEqual([
    { term: "Ippon", aliases: [] },
    { term: "JCH", aliases: ["J C H"] },
  ]);
});

it.each([
  [
    "the window gets too small",
    (test: TestApp) => test.screen.resize(20, 5),
    "it was out of sight",
  ],
  [
    "another question stands above it",
    (test: TestApp) =>
      test.app.open({
        kind: "choose",
        title: "Another",
        answers: [{ key: "n", label: "No", run: () => {} }],
      }),
    "it was out of sight",
  ],
  [
    "the machine goes away",
    (test: TestApp) => test.client.fake.disconnect(test.app.overview().hosts[0]!.environmentId),
    "is not connected",
  ],
])("ends the recording when %s, and sends nothing by itself", async (what, happens, why) => {
  microphone(SOUND);
  const { test, transcribe, files } = open();
  await begin(test);
  await test.play("<enter>");
  await expect.poll(text(test)).toContain("● Recording");
  happens(test);
  for (let step = 0; step < 12; step += 1) await test.pass(200);
  const [file] = files();
  const { size } = NodeFS.statSync(file!);
  test.screen.resize(120, 40);
  await test.pass(100);
  expect(test.screen.text()).not.toContain("● Recording");
  // It is still there to be answered.
  if (test.screen.text().includes("Another")) await test.play("n");
  else expect(what).not.toContain("question");
  await test.pass(100);
  expect(test.screen.text()).toContain(why);
  expect(transcribe).not.toHaveBeenCalled();
  expect(NodeFS.statSync(file!).size).toBe(size);
});

it("shows the line reversed over the whole width where there are no colours", async () => {
  microphone(SOUND);
  const { file } = open();
  const test = createTestApp({ file, screen: { capabilities: { colors: "none" } } });
  await begin(test);
  await test.play("<enter>");
  await expect.poll(text(test)).toMatch(/● Recording 0:0\d/u);
  const { y } = test.screen.find("● Recording")!;
  for (const x of [1, 40, 79]) expect(test.screen.cell(x, y).paper).toBe("marked");
});
