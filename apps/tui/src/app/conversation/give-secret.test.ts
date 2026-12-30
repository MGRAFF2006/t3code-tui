/** Secrets out of a source, for the agent without being asked, and a key that was pasted by mistake. */
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";

const golden = async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>golden<enter>");
  const ref = test.app.page().thread!()!;
  return { test, ref, draft: () => test.client.open(ref).draft.get() };
};
const KEY = `ghp_aBCdE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5`;

it("answers a request from a source, and a wrong reference is back in the line", async () => {
  const { test, ref } = await golden();
  test.client.fake.ask(ref, "secret");
  await test.pass(400);
  expect(test.screen.text()).toContain("^O from 1Password");
  await test.play("<ctrl+o>", "nonsense<enter>");
  expect(test.screen.text()).toContain("nonsense");
  await test.play("<ctrl+u>op://vault/item/field<enter>");
  await test.pass(400);
  expect(test.screen.text()).toContain("❯ Ask anything");
});

it("gives a secret: only its name is in the box, and nothing is sent", async () => {
  const { test, draft } = await golden();
  await test.play("Use ", "<ctrl+k>agent a secret<enter>", "TEAM_TOKEN<enter>");
  await test.play("<enter>", "made-up<enter>");
  expect(test.screen.text()).toContain("[TEAM_TOKEN, secret]");
  expect(test.screen.text()).not.toContain("made-up");
  expect(draft()).toContain("TEAM_TOKEN");
  expect(draft()).not.toContain("made-up");
});

it("notices a pasted key and turns it into a secret, which Ctrl+Z does not bring back", async () => {
  const { test, draft } = await golden();
  await test.play("Take ");
  await test.send({ type: "paste", text: KEY });
  await soon(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("This looks like a key.");
  });
  await test.play("<ctrl+k>", "<enter>", "<enter>");
  expect(test.screen.text()).toMatch(/Take \[\w+, secret\]/u);
  expect(draft()).not.toContain(KEY);
  await test.play("<ctrl+z>");
  expect(draft()).not.toContain(KEY);
});

it("takes every pasted key out, also of a folded paste and where it stands twice", async () => {
  const { test, draft } = await golden();
  const OTHER = `ghp_ZY9xW8vU7tS6rQ5pO4nM3lK2jI1hG0fE9dC8`;
  const rows = Array.from({ length: 14 }, (_, index) => `NAME_${index}=${index}`);
  await test.send({
    type: "paste",
    text: [...rows, `GITHUB_TOKEN=${KEY}`, `OTHER_TOKEN=${OTHER}`, `AGAIN=${KEY}`].join("\n"),
  });
  for (const key of [KEY, OTHER]) {
    await soon(async () => {
      await test.pass(10);
      expect(test.screen.text()).toContain("This looks like a key.");
    });
    expect(draft()).toContain(key);
    await test.play("<ctrl+k>", "<enter>", "<enter>");
    await soon(async () => {
      await test.pass(10);
      expect(draft()).not.toContain(key);
    });
  }
  expect(draft()).toContain("NAME_13=13");
  expect(test.screen.text()).not.toContain("This looks like a key.");
  await test.play("<ctrl+z>");
  expect(draft()).not.toMatch(/ghp_/u);
});

/** What goes to the server, and what stands above the box. */
const sending = async () => {
  const { client } = createTestApp();
  const sent: Array<string> = [];
  const test = createTestApp({
    size: [120, 40],
    client: {
      ...client,
      open: (ref) => {
        const handle = client.open(ref);
        return {
          ...handle,
          send: (text, delivery, options) => {
            sent.push(text);
            return handle.send(text, delivery, options);
          },
        };
      },
    },
  });
  await test.play("<ctrl+k>golden<enter>");
  const warns = (does: boolean) =>
    soon(async () => {
      await test.pass(10);
      expect(/looks like a key/iu.test(test.screen.text())).toBe(does);
    });
  return { test, sent, warns, ref: test.app.page().thread!()! };
};

it("warns as long as the text that would be sent holds a key, however it came there", async () => {
  const { test, sent, warns } = await sending();
  await test.play(`Use ${KEY}.`);
  await warns(true);
  await test.play("<ctrl+u>");
  await warns(false);
  await test.play("<ctrl+z>");
  await warns(true);
  // Another key by one letter, which nobody pasted.
  await test.play("<backspace><backspace>", "Z");
  await warns(true);
  await test.play("<ctrl+k>", "<enter>", "<enter>");
  await warns(false);
  await test.play(" now<enter>");
  await soon(async () => {
    await test.pass(10);
    expect(sent).toHaveLength(1);
  });
  expect(sent[0]).toMatch(/^Use GITHUB_TOKEN \(saved in .* now$/u);
  expect(sent[0]).not.toContain("ghp_");
});

it("sends no key of a folded paste once all of them are kept, and does not take a key for a name", async () => {
  const { test, sent, warns } = await sending();
  const other = KEY.replace("aB", "ZY");
  const rows = Array.from({ length: 14 }, (_, index) => `NAME_${index}=${index}`);
  await test.send({
    type: "paste",
    text: [...rows, `GITHUB_TOKEN=${KEY}`, `"other": "${other}",`, `url: https://x:${KEY}@h`].join(
      "\n",
    ),
  });
  await warns(true);
  await test.play("<ctrl+k>", "<enter>", "<ctrl+u>", `${KEY}<enter>`);
  await soon(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("This looks like the key itself.");
  });
  await test.play("<ctrl+u>", "ONE<enter>");
  await soon(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("[ONE, secret]");
  });
  await warns(true);
  await test.play("<ctrl+k>", "<enter>", "<ctrl+u>", "TWO<enter>");
  await warns(false);
  await test.play("<enter>");
  await soon(async () => {
    await test.pass(10);
    expect(sent).toHaveLength(1);
  });
  expect(sent[0]).toContain("NAME_13=13");
  expect(sent[0]).not.toContain("ghp_");
  expect(sent[0]!.match(/ONE \(saved in/gu)).toHaveLength(2);
  expect(sent[0]!.match(/TWO \(saved in/gu)).toHaveLength(1);
});
