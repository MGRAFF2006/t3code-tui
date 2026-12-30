/** What the box can do beside plain text: Markdown, files out of long pastes, quotes of output, and going on elsewhere. */
import { describe, expect, it, vi } from "vite-plus/test";
import type { AttachmentSource } from "../../client/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { fromText } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { createTestApp } from "../testing.ts";
import { FORMATS } from "./format-text.ts";
import { at, createScene, entry } from "./scene.ts";
import { soon } from "../testing-soon.ts";

const lineWith = (text: string, anchor: number, caret: number): LineState => ({
  ...insert(createLine({ multiline: true }), fromText(text)),
  caret: { at: caret, anchor, rowEnd: false },
});

describe("formatting", () => {
  it.each([
    ["Bold", "make it bold", 8, 12, "make it **bold**"],
    ["Bold", "make it bold", 10, 10, "make it **bold**"],
    ["Bold", "make it **bold**", 10, 14, "make it bold"],
    ["Code", "", 0, 0, "``"],
    ["List", "one\ntwo", 0, 7, "- one\n- two"],
    ["List", "- one\n- two", 0, 11, "one\ntwo"],
    ["Numbered list", "one\ntwo", 5, 5, "one\n1. two"],
    ["Numbered list", "one\ntwo", 0, 7, "1. one\n2. two"],
    ["Heading", "# Title", 3, 3, "Title"],
    ["List", "\nb", 0, 0, "- \nb"],
    ["List", "- [ ] x", 0, 0, "- x"],
    ["To-do list", "- x\n1. y", 0, 8, "- [ ] x\n- [ ] y"],
    ["Quote", "- x", 0, 0, "> - x"],
    ["Code block", "a = 1", 0, 5, "```\na = 1\n```"],
  ])("%s in %j from %i to %i", (name, text, anchor, caret, expected) => {
    const { change } = FORMATS.find((each) => each.name === name)!;
    expect(lineText(change(lineWith(text, anchor, caret)))).toBe(expected);
  });

  it("is chosen from the commands and can be undone", async () => {
    const test = createTestApp();
    await test.play(
      "<ctrl+k>member<enter>",
      "one",
      "<ctrl+k>format the text<enter>",
      "to-do<enter>",
    );
    expect(test.screen.text()).toContain("❯ - [ ] one");
    await test.play("<ctrl+z>");
    expect(test.screen.text()).toContain("❯ one");
  });
});

it("asks for a file, a thread or a model from the commands", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "see", "<ctrl+k>mention a file<enter>");
  await test.pass(400);
  expect(test.screen.text()).toContain("❯ see @");
  expect(test.screen.text()).toContain("Files, threads, projects and models");
});

it("makes a file of a long paste, in its place", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "look at ");
  const text = Array.from({ length: 30 }, (_, index) => `line ${index}`).join("\n");
  await test.send({ type: "paste", text });
  expect(test.screen.text()).toContain("[Text 1: 30 lines]");
  await test.play("<ctrl+k>attach the pasted<enter>");
  await test.pass(100);
  expect(test.screen.text()).toMatch(/❯ look at \[File 1: pasted-text\.txt/u);
  expect(test.screen.text()).not.toContain("[Text 1");
});

it("quotes what a tool brought back", async () => {
  const scene = createScene(
    [
      entry("message", "20:50", { from: "you", text: "Go" }),
      entry("tool", "20:51", { label: "npm test", startedAt: at("20:51"), endedAt: at("20:52") }),
    ],
    { details: { "npm test": "$ npm test\n\n1 failed\n```\nodd" } },
  );
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<escape>", "<ctrl+k>quote in your<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("[Output: npm test, 5 lines]");
  await test.play("why?<enter>");
  // The fence is longer than any in the output, so nothing breaks out of it.
  expect(scene.calls.find((call) => call.startsWith("send"))).toContain("````\n$ npm test");
});

it("goes on with another model after a failed turn", async () => {
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })], {
    thread: { canRetryTurn: true },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<ctrl+k>go on with another<enter>", "sonnet<enter>");
  await test.pass(100);
  expect(scene.calls.filter((call) => !call.startsWith("seen"))).toEqual([
    expect.stringMatching(/^model \S*sonnet/u),
    "retry turn",
  ]);
});

it("compacts the conversation, but does not take files of the box along", async () => {
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<ctrl+k>compact the<enter>");
  await test.pass(100);
  expect(scene.calls).toContain("send /compact send");
  await test.send({ type: "paste", text: "/tmp/foto.png" });
  await test.pass(100);
  await test.play("<ctrl+k>compact the");
  expect(test.screen.text()).toContain("Send or remove the files in the box first.");
});

it("leaves large pictures as they are when the person wants that", async () => {
  for (const shrinkImages of [true, false]) {
    const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
    const { draft } = scene.client.open(scene.client.overview.get().threads[0]!.ref);
    const attach = vi.spyOn(draft, "attach");
    const test = createTestApp({ client: scene.client, settings: { shrinkImages } });
    await test.play(scene.keys);
    await test.send({ type: "paste", text: "/tmp/foto.png" });
    await test.pass(100);
    const source: AttachmentSource = attach.mock.calls[0]![0];
    expect(source.largest).toBe(shrinkImages ? 2_000 : undefined);
  }
});

it("opens a pull request that a message names", async () => {
  const scene = createScene([
    entry("message", "20:50", { from: "you", text: "Go" }),
    entry("message", "20:51", {
      text: "It is [#41](https://github.com/judo-club/scoreboard/pull/41).",
    }),
  ]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "<escape>");
  expect(test.screen.row(23)).toContain("Enter open the pull request");
  await test.play("<enter>");
  await soon(async () => {
    await test.pass(0);
    expect(test.screen.row(0)).toContain("41");
  });
});

it("puts words behind /clear that were refused in one place only", async () => {
  for (const stays of [true, false]) {
    const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
    const { ref } = scene.client.overview.get().threads[0]!;
    const send = async (text: string) => {
      // What stands in the conversation is no draft any more.
      if (stays) scene.client.open(ref).draft.set("");
      if (stays)
        scene.change({}, [
          entry("message", "20:50", { from: "you", text: "Go" }),
          entry("unconfirmed", "20:51", { text, state: "refused", problem: "No." } as never),
        ]);
      return { ok: false as const, message: "T3 did not take it." };
    };
    const test = createTestApp({
      client: { ...scene.client, open: (at) => ({ ...scene.client.open(at), send }) },
    });
    await test.play(scene.keys, "/clear Look at the clock<enter>");
    await test.pass(100);
    expect(test.screen.text()).toContain("T3 did not take it.");
    expect(scene.client.open(ref).draft.get()).toBe(stays ? "" : "Look at the clock");
    expect(test.screen.text().match(/Look at the clock/gu)).toHaveLength(1);
  }
});

it.each(["/clear", "/plan"])(
  "keeps what was typed while %s with words was refused",
  async (name) => {
    const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
    const { ref } = scene.client.overview.get().threads[0]!;
    let refuse = () => {};
    const answer = new Promise<{ ok: false; message: string }>((resolve) => {
      refuse = () => resolve({ ok: false, message: "T3 did not take it." });
    });
    const test = createTestApp({
      client: {
        ...scene.client,
        open: (at) => ({
          ...scene.client.open(at),
          send: () => answer,
          setInteractionMode: () => answer,
        }),
      },
    });
    await test.play(scene.keys, `${name} Look at the clock<enter>`, "And the bell");
    refuse();
    await test.pass(100);
    await test.play("!");
    const first = name === "/plan" ? "/plan Look at the clock" : "Look at the clock";
    expect(scene.client.open(ref).draft.get()).toBe(`${first}\n\nAnd the bell!`);
  },
);

describe("/clear", () => {
  const golden = async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>golden<enter>");
    const ref = test.app.page().thread!()!;
    return { test, ref };
  };

  it("begins anew with the next message, and ⌫ takes that back", async () => {
    const { test, ref } = await golden();
    const fresh = () => test.client.open(ref).get().freshStarts.length;
    await test.play("/clear<enter>");
    expect(test.screen.text()).toContain("❯ The next message begins anew");
    await test.play("<backspace>");
    expect(test.screen.text()).not.toContain("begins anew");
    await test.play("/clear<enter>", "Only this");
    expect(test.screen.text()).toContain("The agent begins anew and sees nothing");
    // It is still meant after a look at another thread.
    await test.play("<ctrl+k>keyboard<enter>", "<ctrl+k>golden<enter>");
    expect(test.screen.text()).toContain("The agent begins anew and sees nothing");
    await test.play("<enter>");
    await test.pass(400);
    expect(fresh()).toBe(1);
    expect(test.screen.text()).toMatch(/The agent began anew here[^❯]*❯ Only this/u);
    // Only that one message.
    expect(test.screen.text()).not.toContain("begins anew");
  });

  it("sends the words behind it at once", async () => {
    const { test, ref } = await golden();
    await test.play("/clear Look at the clock<enter>");
    await test.pass(400);
    expect(test.client.open(ref).get().freshStarts).toHaveLength(1);
    expect(test.screen.text()).toContain("❯ Look at the clock");
    expect(test.screen.text()).not.toContain("❯ /clear");
  });
});

it("begins a message with a template that the agent saved, behind what stands there", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter>");
  const ref = test.app.page().thread!()!;
  test.client.fake.saveTemplate(ref);
  await test.play("For the club.<escape><end>");
  // T3's rules for what Codex writes come with the first such message.
  await soon(async () => {
    await test.pass(100);
    expect(test.screen.text()).toContain("Document template");
  });
  await test.play("<ctrl+k>use template<enter>");
  await test.pass(100);
  const text = test.client.open(ref).draft.get();
  expect(text).toMatch(/^For the club\.\n\n.+/u);
  // A second time changes nothing.
  await test.play("<escape><end><ctrl+k>use template<enter>");
  expect(test.client.open(ref).draft.get()).toBe(text);
});
