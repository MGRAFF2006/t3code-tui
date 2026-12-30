/** Text generators and usage sources, as folds of Providers. */
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>providers<enter>";
const GENERATORS = "<home>jjjjjj<enter>";

it("a new address takes neither a kept key nor one that was typed for the old one", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, GENERATORS, "jj<enter>");
  expect(test.screen.text()).toMatch(/Key +kept/u);
  await test.play("<down><enter>", "<enter>", "made-up<enter>");
  expect(test.screen.text()).toMatch(/Key +••••/u);
  await test.play("<up><enter>", "<ctrl+u>https://other.example/v1<enter>");
  expect(test.screen.text()).toMatch(/Key +none/u);
  expect(test.screen.text()).toContain("a kept key goes to no new address");
  expect(test.screen.text()).not.toContain("made-up");
});

it("a known service only asks for its key, and its models can write the titles", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(
    "<ctrl+k>add text generator<enter>",
    "anthropic<enter>",
    "<enter>",
    "made-up<enter>",
  );
  expect(test.screen.text()).toContain("Anthropic is added.");
  await test.play("<ctrl+k>text generation model<enter>", "<enter>", "writer");
  expect(test.screen.text()).toMatch(/Small writer +Anthropic/u);
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/Text generation model +small-writer/u);
});

it("turns one off, and asks before it removes one", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play(OPEN, GENERATORS, "j", "v");
  expect(test.screen.text()).toMatch(/Club server +Off/u);
  await test.play("x");
  expect(test.screen.text()).toContain("Remove Club server from homelab-dev?");
  await test.play("y");
  expect(test.screen.text()).toContain("Club server is removed.");
});

it("Usage names a source that could not be read and leads to it", async () => {
  const test = createTestApp({ size: [80, 40] });
  await test.play("<ctrl+k>usage<enter>");
  expect(test.screen.text()).toContain("quota.lan could not be read.");
  await test.play("<home>nn", "<enter>");
  expect(test.screen.text()).toMatch(/▎✗ quota\.lan/u);
});
