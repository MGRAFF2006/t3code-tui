import { expect, it } from "@effect/vitest";
import { filledPage } from "./page.ts";

it("fills the forge's page with the person's own words, and leaves a text out that does not fit", () => {
  const github = { web: "https://github.com/o/r", forge: "github" };
  const { url } = filledPage(github, "fix/größe#1", { title: "A & B", text: "1\n2" })!;
  const page = new URL(url);
  expect(decodeURIComponent(page.pathname)).toBe("/o/r/compare/fix/größe#1");
  expect(Object.fromEntries(page.searchParams)).toEqual({
    quick_pull: "1",
    title: "A & B",
    body: "1\n2",
  });
  const long = filledPage(github, "fix", { title: "A", text: "ä".repeat(3_000) })!;
  expect(long.withoutText).toBe(true);
  expect(new URL(long.url).searchParams.has("body")).toBe(false);
});
