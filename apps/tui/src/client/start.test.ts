import { expect, it } from "@effect/vitest";
import { accessProblem } from "./start.ts";

it("never lets an agent start with another access than the one asked for", () => {
  const provider = {
    instanceId: "bold",
    driver: "acpRegistry",
    displayName: "Bold",
    supportedRuntimeModes: ["full-access"],
  } as never;
  expect(accessProblem("approval-required", provider)).toContain("Bold cannot work with");
  expect(accessProblem("full-access", provider)).toBeNull();
  expect(accessProblem("supervised" as never, undefined)).not.toBeNull();
});
