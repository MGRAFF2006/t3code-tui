import { expect, it } from "vite-plus/test";
import { isWhole } from "./rows.ts";

const told = { phase: "connected", told: true } as const;
const machine = (phase: "connecting" | "connected" | "reconnecting" | "offline") => ({
  phase,
  told: false,
});
const whole = (
  ...hosts: ReadonlyArray<({ told: boolean } & ReturnType<typeof machine>) | typeof told>
) => isWhole(hosts, (host) => host.told);

it("waits for machines that are on their way, not for one that is away", () => {
  expect(whole()).toBe(true);
  expect(whole(told)).toBe(true);
  expect(whole(told, machine("connecting"))).toBe(false);
  expect(whole(told, machine("connected"))).toBe(false);
  expect(whole(told, machine("reconnecting"), machine("offline"))).toBe(true);
  expect(whole(machine("offline"))).toBe(false);
});
