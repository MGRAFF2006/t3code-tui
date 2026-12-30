/** Where a machine reads secrets from. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>settings<enter>";

it("adds a source, tries it and removes it after a question", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "o", "homelab-dev", "<enter>", "f", "1password", "<tab>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/sources-120x40.txt");
  await test.play(
    "G",
    "<enter>",
    "<enter>",
    "Work<enter>",
    "<down><enter>",
    "work.1password.eu<enter>",
  );
  await test.play("<down><enter>");
  expect(test.screen.text()).toContain("homelab-dev reads from Work now.");
  await test.pass(500);
  await test.play("<home>", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/source-120x40.txt");
  await test.play("<down><down><enter>", "nonsense<enter>");
  expect(test.screen.text()).toContain("op://");
  await test.play("<escape>", "x");
  expect(test.screen.text()).toContain("Codex · OPENAI_API_KEY");
  await test.play("n");
  expect(test.screen.text()).toContain("Club");
});

it("says why there is none where T3 cannot read any, and still takes a typed one", async () => {
  const fake = createFakeClient();
  const client: typeof fake = {
    ...fake,
    secrets: (environmentId) => {
      const all = fake.secrets(environmentId);
      return { ...all, get: () => ({ ...all.get(), unavailable: "It cannot.", sources: [] }) };
    },
  };
  const test = createTestApp({ client, size: [120, 40] });
  await test.play(OPEN, "o", "homelab-dev", "<enter>", "f", "typed ones", "<enter>");
  expect(test.screen.text()).toContain("T3 on homelab-dev was started without secret sources");
  await test.play(
    "<escape><escape><escape>",
    "<ctrl+k>providers<enter>",
    "<enter>",
    "f",
    "api key",
    "<enter>",
  );
  expect(test.screen.text()).toContain("Type it");
  expect(test.screen.text()).toContain("was started without secret sources");
  // What was typed can be looked at, and hidden again.
  await test.play("<down><up><enter>", "sk-club-1");
  expect(test.screen.text()).not.toContain("sk-club-1");
  await test.play("<tab>");
  expect(test.screen.text()).toContain("sk-club-1");
  await test.play("<tab>");
  expect(test.screen.text()).not.toContain("sk-club-1");
});
