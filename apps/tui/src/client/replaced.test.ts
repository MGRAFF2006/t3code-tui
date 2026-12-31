import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { type Entry, isReplacement, outlived } from "./replaced.ts";

const one = (id: string, label: string, more: Partial<Entry> = {}): Entry => ({
  environmentId: id as EnvironmentId,
  label,
  addresses: [`http://${label}:3773`],
  connected: false,
  replaced: false,
  ...more,
});
const gone = (...entries: ReadonlyArray<Entry>) => [...outlived(entries)];

it("knows a machine that was set up anew, whoever of the two answers", () => {
  expect(
    gone(one("old", "nas", { replaced: true }), one("new", "NAS", { connected: true })),
  ).toEqual(["old"]);
  // Over another way than before.
  const tunnel = { connected: true, addresses: ["ssh:nas:"] };
  expect(gone(one("old", "nas", { replaced: true }), one("new", "nas", tunnel))).toEqual(["old"]);
  // The next morning neither answers, and twice anew leaves only the last one.
  expect(gone(one("old", "nas"), one("new", "nas"))).toEqual(["old"]);
  expect(gone(one("a", "nas", { replaced: true }), one("b", "nas", { replaced: true }))).toEqual([
    "a",
  ]);
});

it("goes by what this client found itself when the new one has another name", () => {
  const entries = [one("old", "nas", { replaced: true }), one("new", "box-1", { connected: true })];
  expect(gone(...entries)).toEqual([]);
  expect([...outlived(entries, { old: "new" })]).toEqual(["old"]);
  expect([...outlived([entries[0]!], { old: "new" })]).toEqual([]);
});

it("never takes one machine for another", () => {
  expect(gone(one("old", "nas", { replaced: true }))).toEqual([]);
  expect(
    gone(one("a", "nas"), one("b", "nas", { connected: true, addresses: ["http://other:3773"] })),
  ).toEqual([]);
  // The router gave the address of the one to the other.
  const taken = { connected: true, addresses: ["http://nas:3773"] };
  expect(gone(one("a", "nas", { replaced: true }), one("b", "laptop", taken))).toEqual([]);
  expect(gone(one("a", "nas", { connected: true }), one("b", "nas", { connected: true }))).toEqual(
    [],
  );
});

it("finds it in the words of T3, which has no other sign for it", () => {
  const reason = "configuration";
  const message =
    "This address now runs a different T3 Code install (a, not b). Remove this connection and add it again.";
  expect(isReplacement({ reason, message })).toBe(true);
  // Our own way over SSH.
  const host =
    "That host reaches homelab-dev, a different machine. Add it as its own machine instead.";
  expect(isReplacement({ reason, message: host })).toBe(true);
  expect(isReplacement({ reason, message: "The address is wrong." })).toBe(false);
  expect(isReplacement(null)).toBe(false);
});
