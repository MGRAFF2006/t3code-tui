import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { type Entry, isReplacement, outlived, successorIn } from "./replaced.ts";

const one = (id: string, label: string, more: Partial<Entry> = {}): Entry => ({
  environmentId: id as EnvironmentId,
  label,
  addresses: [`http://${label}:3773`],
  connected: false,
  replacedBy: null,
  ...more,
});
const gone = (...entries: ReadonlyArray<Entry>) => [...outlived(entries)];

it("knows a machine that was set up anew by the id that answers in its place, or by the same name at the same address", () => {
  // Over another way than before.
  const tunnel = { connected: true, addresses: ["ssh:nas:"] };
  expect(gone(one("old", "nas", { replacedBy: "new" }), one("new", "NAS", tunnel))).toEqual([
    "old",
  ]);
  // The next morning neither answers, and twice anew leaves only the last one.
  expect(gone(one("old", "nas"), one("new", "nas"))).toEqual(["old"]);
  expect(gone(one("a", "nas", { replacedBy: "c" }), one("b", "nas", { replacedBy: "c" }))).toEqual([
    "a",
  ]);
});

it("goes by what this client found itself when the new one has another name", () => {
  const entries = [
    one("old", "nas", { replacedBy: "new" }),
    one("new", "box-1", { connected: true }),
  ];
  expect(gone(...entries)).toEqual([]);
  expect([...outlived(entries, { old: "new" })]).toEqual(["old"]);
  expect([...outlived([entries[0]!], { old: "new" })]).toEqual([]);
});

it("does not hide a machine for another one that only has the same name", () => {
  const elsewhere = { connected: true, addresses: ["http://10.0.0.9:3773"] };
  expect(gone(one("a", "ubuntu"), one("b", "ubuntu", elsewhere))).toEqual([]);
  // Somebody else answers at its address, and that is not this one either.
  expect(gone(one("a", "ubuntu", { replacedBy: "c" }), one("b", "ubuntu", elsewhere))).toEqual([]);
});

it("does not hide a machine for another one that only got its address", () => {
  const taken = { connected: true, addresses: ["http://nas:3773"] };
  expect(gone(one("a", "nas", { replacedBy: "b" }), one("b", "laptop", taken))).toEqual([]);
});

it("hides nothing that is connected or stands alone", () => {
  expect(gone(one("old", "nas", { replacedBy: "new" }))).toEqual([]);
  expect(gone(one("a", "nas", { connected: true }), one("b", "nas", { connected: true }))).toEqual(
    [],
  );
});

it("finds it in the words of T3 and of our way over SSH, with the id that answers now", () => {
  const said = (message: string) => ({ reason: "configuration", message });
  const id = "b518e98d-7a8c-4093-a9cd-4095597442d0";
  const atAddress = said(
    `This address now runs a different T3 Code install (${id}, not a). Remove this connection and add it again.`,
  );
  const overSsh = said(
    `That host reaches homelab-dev, a different machine (${id}). Add it as its own machine instead.`,
  );
  for (const failure of [atAddress, overSsh]) {
    expect(isReplacement(failure)).toBe(true);
    expect(successorIn(failure)).toBe(id);
  }
  expect(isReplacement(said("The address is wrong."))).toBe(false);
  expect(successorIn(null)).toBeNull();
});
