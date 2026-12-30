/** Going back, plans, files on messages, the queue and other agents, from the keys to the client. */
// oxlint-disable effecttsgo/node-builtin-import -- a folder to pick a file from
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import type { Attachment } from "../../client/types.ts";
import { serveEmulator } from "../../ui/emulator/testing.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { createScene, entry } from "./scene.ts";
import * as asks from "./scenes-asks.ts";
import * as scenes from "./scenes.ts";
import { soon } from "../testing-soon.ts";

const hints = (test: TestApp) => test.screen.row(test.screen.terminal.rows - 1);
const home = (test: TestApp) => test.app.overview().hosts[0]!.environmentId;
const picture: Attachment = {
  id: "picture",
  type: "image",
  name: "foto.png",
  mimeType: "image/png",
  sizeBytes: 48_213,
};
afterEach(() => vi.unstubAllEnvs());

describe("going back", () => {
  it("edits from an earlier message, and gives the draft back afterwards or on Esc", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>", "my draft", "<escape>", "pp", "e");
    expect(test.screen.text()).toContain("Edit from 18:00, later messages go");
    await test.play("<escape><tab>");
    expect(test.screen.text()).toContain("❯ my draft");
    await test.play("<escape>", "e", "<ctrl+a>", "Render it once a day", "<enter>");
    expect(test.screen.text()).toContain("1 later message of yours leave");
    await test.play("<enter>");
    expect(test.screen.text()).toContain("Keep the files as they are");
    await test.play("1");
    await test.pass(100);
    expect(test.screen.text()).toMatch(/❯ Render it once a day +\d/u);
    expect(test.screen.text()).not.toContain("And keep the filter?");
    expect(test.screen.text()).toContain("❯ my draft");
  });

  it("keeps the changed text when going back fails", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter><escape>pe", " Please.", "<enter>");
    test.client.fake.failNext("rewind", "The agent did not go back in time.");
    await test.play("1");
    await test.pass(100);
    expect(test.screen.text()).toContain("did not go back in time");
    expect(test.screen.text()).toMatch(/❯ .* Please\./u);
  });
});

it("carries out a plan here or in a new thread, or asks for changes", async () => {
  for (const [keys, call] of [
    ["1", "implement here"],
    ["2", "implement new thread"],
    ["<tab>Use three disks<enter>", "send Use three disks send"],
  ] as const) {
    const scene = scenes.plan();
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await test.pass(400);
    await test.play(keys);
    await test.pass(750);
    expect(scene.calls).toContain(call);
  }
});

it("takes the output of a terminal along, in the form every client reads", async () => {
  const stop = serveEmulator();
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter>", "why ", "<ctrl+k>attach terminal<enter>");
  await soon(async () => {
    await test.pass(0);
    expect(test.screen.text()).toMatch(/❯ why \[pnpm dev, lines 1-\d+\]/u);
  });
  await test.play(" so slow?<enter>");
  await test.pass(100);
  expect(test.screen.text()).toMatch(/❯ why \[pnpm dev, lines 1-\d+\] so slow\?/u);
  stop();
});

describe("files", () => {
  it("makes a piece of a pasted path, sends it, and keeps it for later while offline", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>");
    await test.send({ type: "paste", text: "'/home/mathis/My Pictures/foto.png'" });
    await test.play("look");
    expect(test.screen.text()).toContain("❯ [Image 1: foto.png] look");
    await test.play("<ctrl+a><left><right><backspace>");
    test.client.fake.disconnect(home(test));
    await test.send({ type: "paste", text: "/tmp/missing.png" });
    expect(test.screen.text()).toContain("/tmp/missing.png");
    await test.play("<ctrl+a><backspace>");
    await test.send({ type: "paste", text: "/tmp/other.png" });
    await test.play("<enter>");
    expect(test.screen.text()).toContain("not sent yet");
    expect(test.screen.text()).toMatch(/\[Image 1: other\.png\] +48 kB/u);
    expect(test.screen.text()).not.toContain("foto.png");
  });

  it("shows how far an upload is, and tries again with Ctrl+R", async () => {
    const client = createFakeClient();
    const test = createTestApp({ client });
    await test.play("<ctrl+k>member<enter>");
    client.fake.failNext("upload", "homelab-dev has no room left.");
    await test.send({ type: "paste", text: "/tmp/foto.png" });
    expect(test.screen.text()).toContain("[Image 1: foto.png, not uploaded]");
    expect(test.screen.text()).toContain("homelab-dev has no room left.");
    await test.play("<ctrl+r>");
    expect(test.screen.text()).toContain("[Image 1: foto.png]");
  });

  it("picks a file from the folders of this machine", async () => {
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "attach-"));
    NodeFS.mkdirSync(NodePath.join(folder, "plans"));
    NodeFS.writeFileSync(NodePath.join(folder, "plans", "hall.pdf"), "x");
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter><ctrl+k>attach file<enter>");
    // Behind the folder that stands there already.
    await test.send({ type: "paste", text: `${folder}/pla` });
    await test.play("<enter>");
    expect(test.screen.text()).toContain("hall.pdf");
    await test.play("<enter>");
    expect(test.screen.text()).toContain("❯ [File 1: hall.pdf]");
    NodeFS.rmSync(folder, { recursive: true });
  });

  it("shows a picture in place where the terminal can, and copies the link over SSH", async () => {
    const scene = () =>
      createScene([
        entry("message", "14:00", { from: "you", text: "See this", attachments: [picture] }),
      ]);
    const kitty = scene();
    const test = createTestApp({
      client: kitty.client,
      screen: { capabilities: { images: "kitty" } },
    });
    await test.play(kitty.keys, "<escape>");
    expect(hints(test)).toContain("Enter show");
    await test.play("<enter>");
    expect(test.screen.frames.join("")).toContain("\u001b_G");
    expect(hints(test)).toContain("Enter close");

    vi.stubEnv("SSH_CONNECTION", "10.0.0.2 1 10.0.0.1 22");
    const plain = scene();
    const over = createTestApp({ client: plain.client });
    await over.play(plain.keys, "<escape>");
    expect(hints(over)).toContain("Enter copy the link");
    await over.play("<enter>");
    expect(over.screen.copied[0]).toMatch(/^http/u);
  });
});

it("folds a long pasted message and opens it with Enter", async () => {
  const text = Array.from({ length: 60 }, (_, index) => `row ${index + 1}`).join("\n");
  const scene = createScene([entry("message", "14:00", { from: "you", text })]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<escape>");
  expect(test.screen.text()).toContain("… 48 more lines, Enter opens them");
  await test.play("<enter>G");
  expect(test.screen.text()).toContain("row 60");
});

it("sets up a worktree again after its script failed, and cancels one that runs", async () => {
  const failed = scenes.setup("failed");
  const test = createTestApp({ client: failed.client });
  await test.play(failed.keys, "<ctrl+r>");
  expect(failed.calls).toContain("retry setup");
  const runs = scenes.setup();
  const second = createTestApp({ client: runs.client });
  await second.play(runs.keys, "<ctrl+c>");
  expect(hints(second)).toContain("Cancel the setup? ^C again does it.");
  await second.play("<ctrl+c>");
  expect(runs.calls).toContain("cancel setup");
  // T3 cannot cancel it any more once the agent works beside it.
  const beside = scenes.setup();
  const { setup } = beside.client.open(beside.client.overview.get().threads[0]!.ref).get();
  beside.change({ running: false, setup: { ...setup!, canCancel: false } });
  const third = createTestApp({ client: beside.client });
  await third.play(beside.keys, "<ctrl+c>");
  expect(hints(third)).toContain("The setup script still runs. ^T goes to its terminal");
});

it("saves a file next to what has its name, and never through a link", async () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "conversation-save-"));
  const secret = NodePath.join(folder, "secret");
  const wanted = NodePath.join(folder, "foto.png");
  NodeFS.writeFileSync(secret, "mine");
  NodeFS.symlinkSync(secret, wanted);
  const scene = createScene([
    entry("message", "20:50", { from: "you", text: "Look", attachments: [picture] }),
  ]);
  const client = {
    ...scene.client,
    attachmentBytes: async () => ({ ok: true as const, bytes: new Uint8Array([1, 2, 3]) }),
  };
  const test = createTestApp({ client });
  await test.play(scene.keys, "<escape>", "<ctrl+k>save the file<enter>", "<ctrl+u>");
  await test.send({ type: "paste", text: wanted });
  await test.play("<enter>");
  await soon(async () => {
    await test.pass(0);
    expect(NodeFS.readdirSync(folder).toSorted()).toEqual(["foto (2).png", "foto.png", "secret"]);
  });
  expect(NodeFS.readFileSync(secret, "utf8")).toBe("mine");
  NodeFS.rmSync(folder, { recursive: true });
});

it("puts threads, models and pull requests in as pieces, and opens a thread it names", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "as in @golden");
  await test.pass(400);
  expect(test.screen.text()).toContain("Files, threads, projects and models");
  await test.play("<enter>", "with @opus");
  await test.pass(400);
  await test.play("<enter>", "for #41");
  await test.pass(400);
  await test.play("<tab>");
  const ref = test.app.page().thread!()!;
  const text = test.client.open(ref).draft.get();
  expect(text).toMatch(
    /^as in \[Golden.*\]\(t3-thread:.*\) with model:claudeAgent\/\S+ for \[#41\]\(https:/u,
  );
  expect(test.screen.text()).toContain(
    "❯ as in @Golden score timer drifts after a pause with @claude-opus-5-5 for #41",
  );
  await test.play(" in `src/timer.ts:12`<enter>");
  await test.pass(400);
  expect(test.screen.text()).toMatch(/❯ as in @Golden score timer drifts after a pause/u);
  // A file beside them is in the same choice, or there would be no way to it from here.
  await test.play("<escape>");
  expect(hints(test)).toContain("Enter open what it names");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("src/timer.ts:12");
});

it("puts a draft aside with its files, and back into an empty box", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>");
  await test.send({ type: "paste", text: "/tmp/foto.png" });
  await test.play("later", "<ctrl+s>");
  await test.pass(100);
  expect(test.screen.text()).toContain("❯ Ask anything");
  await test.play("another", "<ctrl+s>");
  await test.pass(100);
  await test.play("<ctrl+s>");
  expect(test.screen.text()).toContain("another");
  await test.play("later<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("❯ [Image 1: foto.png] later");
  expect(test.app.client.stash.get()).toHaveLength(1);
});

it("sends files along with the answer to a question, not with the next message", async () => {
  const scene = asks.question();
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  await test.play("<tab>", "like this ");
  await test.send({ type: "paste", text: "/tmp/foto.png" });
  await test.pass(100);
  expect(test.screen.text()).toContain("❯ like this [Image 1: foto.png]");
  await test.play("<enter>");
  await test.pass(400);
  await test.play("<right>", "1", "<enter>", "<right>", "<enter>");
  await test.pass(100);
  const answer = scene.calls.find((call) => call.startsWith("answer"));
  expect(answer).toContain("foto.png");
  expect(answer).toContain("like this");
});

describe("the queue", () => {
  it("changes the files of a queued message and leaves the draft alone", async () => {
    const scene = createScene(
      [entry("queued", "14:07", { text: "Check this", attachments: [picture] })],
      { thread: { running: true } },
    );
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys, "my draft", "<escape>", "e");
    expect(test.screen.text()).toContain("❯ Check this [Image 1: foto.png]");
    await test.send({ type: "paste", text: "/tmp/other.png" });
    await test.play("<enter>");
    expect(scene.calls).toContain("edit Check this foto.png,other.png");
    await test.play("<tab>");
    expect(test.screen.text()).toContain("❯ my draft");
  });

  it("removes a queued message that is saved empty, and brings it back", async () => {
    const test = createTestApp();
    await test.play(
      "<ctrl+k>golden<enter>",
      "Go on<enter>",
      "Later this<enter>",
      "<up>",
      "<ctrl+u>",
    );
    expect(hints(test)).toContain("Enter remove it");
    await test.play("<enter>");
    await test.pass(100);
    expect(test.screen.text()).not.toContain("Later this");
    await test.play("<escape><ctrl+z>");
    await test.pass(100);
    expect(test.screen.text()).toContain("   Later this");
    expect(test.screen.text()).not.toMatch(/Later this +queued/u);
    expect(hints(test)).toContain("Back in the box, not sent.");
  });

  it("never starts the agent by an undo, and keeps what stands in the box", async () => {
    for (const draft of ["", "half a thought"]) {
      const test = createTestApp();
      await test.play("<ctrl+k>golden<enter>", "Go on<enter>", "Later this ");
      await test.send({ type: "paste", text: "/tmp/foto.png" });
      await test.play("<enter>", draft, "<ctrl+c><ctrl+c>");
      await test.pass(100);
      const thread = () => test.client.open(test.app.page().thread!()!).get();
      const said = thread().entries.filter(({ kind }) => kind === "message").length;
      expect(thread().queuePaused).toBe(true);
      await test.play("<escape>", "G", "x");
      await test.pass(100);
      expect(hints(test)).toContain("Removed. ^Z undoes");
      await test.play("<ctrl+z>");
      await test.pass(100);
      expect(thread().running).toBe(false);
      expect(thread().entries.filter(({ kind }) => kind === "message")).toHaveLength(said);
      expect(thread().entries.some(({ kind }) => kind === "queued")).toBe(false);
      if (draft === "") {
        expect(hints(test)).toContain("Back in the box, not sent.");
        expect(test.screen.text()).toMatch(/\n {3}\[Image 1: foto\.png.*\] Later this/u);
        continue;
      }
      expect(hints(test)).toContain("Put aside, not sent.");
      expect(test.screen.text()).toContain("   half a thought");
      expect(test.client.stash.get()).toMatchObject([
        { text: expect.stringContaining("Later this"), attachments: [{ name: "foto.png" }] },
      ]);
    }
  });

  it("keeps a change of a queued message that Esc leaves, until ^Z takes it up again", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>golden<enter>", "Go on<enter>", "Later this<enter>");
    await test.play("<up>", " and that", "<escape>");
    expect(hints(test)).toContain("Your change was not saved. ^Z takes it up again.");
    expect(test.screen.text()).toMatch(/Later this +queued/u);
    await test.play("<ctrl+z>");
    await test.pass(100);
    expect(test.screen.text()).toContain("❯ Later this and that");
    await test.play("<enter>");
    await test.pass(100);
    expect(test.screen.text()).toMatch(/Later this and that +queued/u);
    // Nothing was changed, so nothing has to be said.
    await test.play("<up>", "<escape>");
    expect(hints(test)).not.toContain("not saved");
  });

  it("puts one message before another", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>", "Start<enter>", "One<enter>", "Two<enter>");
    await test.play("<escape>", "<shift+up>");
    expect(test.screen.text()).toMatch(/❯ Two +queued\n.*❯ One +queued/u);
    await test.play("<shift+down>");
    expect(test.screen.text()).toMatch(/❯ One +queued\n.*❯ Two +queued/u);
  });

  it("answers to a quote", async () => {
    const scene = scenes.reading();
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys, "<escape>", "m", "quote<enter>");
    await test.play("Why?<enter>");
    expect(scene.calls.find((call) => call.startsWith("send"))).toMatch(
      /^send > Fixed\. The drift[\s\S]*\n\n Why\? send$/u,
    );
  });
});

describe("other agents", () => {
  it("opens a side chat over the thread and comes back with Esc", async () => {
    const test = createTestApp({ client: createFakeClient() });
    await test.play("<ctrl+k>member<enter><ctrl+k>side chat<enter>");
    expect(test.screen.row(0)).toContain("‹ Move member list to server rendering");
    await test.play("Why a form?<enter>");
    expect(test.screen.text()).toContain("❯ Why a form?");
    await test.play("<escape><escape>");
    expect(test.screen.row(0)).toMatch(/^ Move member list/u);
  });

  it("lists every agent of a thread, those that wait for an answer too", async () => {
    const test = createTestApp({ client: createFakeClient() });
    await test.play("<ctrl+k>watch the restore<enter><ctrl+k>subagents<enter>");
    expect(test.screen.text()).toContain("Compare the checksums  Haiku 5.5");
    expect(test.screen.text()).toMatch(/\? +List what is missing  Haiku 5.5  needs an answer/u);
  });
});
