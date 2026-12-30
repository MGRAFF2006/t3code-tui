import {
  BearerConnectionProfile,
  BearerConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import { expect, it } from "vite-plus/test";
import { inClearOf } from "./in-clear.ts";

const id = EnvironmentId.make("homelab");
const machine = (httpBaseUrl: string, more: { learned?: true; network?: "tailscale" } = {}) => {
  const base = { environmentId: id, label: "homelab", connectionId: `bearer:${httpBaseUrl}` };
  return [
    id,
    {
      target: new BearerConnectionTarget(base),
      profile: Option.some(
        new BearerConnectionProfile({ ...base, httpBaseUrl, wsBaseUrl: httpBaseUrl, ...more }),
      ),
      enabled: true,
    },
  ] as const;
};
const isFound = (one: ReturnType<typeof machine>, seen: Record<string, string> = { box: id }) =>
  inClearOf([one], seen).length === 1;

it("finds a machine of SSH that is used in plain http, but not on this computer, in Tailscale or over https", () => {
  expect(isFound(machine("http://192.168.178.20:3773/"))).toBe(true);
  expect(isFound(machine("http://203.0.113.7:3773/"))).toBe(true);
  expect(isFound(machine("http://127.0.0.1:3773/"))).toBe(false);
  expect(isFound(machine("https://homelab.example/"))).toBe(false);
  expect(isFound(machine("http://homelab.tail1234.ts.net:3773/"))).toBe(false);
  expect(isFound(machine("http://100.80.12.4:3773/"))).toBe(false);
  // Somebody paired it by a link in their own network and never used SSH.
  expect(isFound(machine("http://192.168.178.20:3773/"), {})).toBe(false);
});
