import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { reflowed } from "./actions.ts";

it.each([
  [60, 15],
  [80, 24],
] as const)("the versions at %ix%i, and the licences behind them", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play("<ctrl+k>about<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/about-${columns}x${rows}.txt`);
  await test.play("l");
  expect(test.screen.text()).toContain("Running from source");
  await test.play("<escape>");
  expect(test.screen.text()).toContain("This client");
});

it("puts lines together that only ended because they were full", () => {
  const full = "Permission is hereby granted, free of charge, to any person obtaining a copy";
  const text = [
    "MIT License",
    "",
    full,
    "of this software",
    "",
    "1. " + full,
    "2. " + full,
    "   of it",
    "-".repeat(80),
    "Next",
  ];
  expect(reflowed(text.join("\n"))).toEqual([
    "MIT License",
    "",
    `${full} of this software`,
    "",
    `1. ${full}`,
    `2. ${full}`,
    "   of it",
    "-".repeat(80),
    "Next",
  ]);
});
