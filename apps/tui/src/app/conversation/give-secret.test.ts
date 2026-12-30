/** Secrets out of a source, for the agent without being asked, and a key that was pasted by mistake. */
import { expect, it, vi } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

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
  await vi.waitFor(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("This looks like a key.");
  });
  await test.play("<ctrl+k>", "<enter>", "<enter>");
  expect(test.screen.text()).toMatch(/Take \[\w+, secret\]/u);
  expect(draft()).not.toContain(KEY);
  await test.play("<ctrl+z>");
  expect(draft()).not.toContain(KEY);
});
