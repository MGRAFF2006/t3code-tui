import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import type { SshHost } from "../machines/types.ts";
import { knownFrom } from "./merge.ts";

const laptop = EnvironmentId.make("laptop");
const homelab = EnvironmentId.make("homelab");
const link = {
  environmentId: homelab,
  label: "homelab-dev",
  through: laptop,
  throughLabel: "laptop",
};
const host = (name: string, address = name, from: SshHost["from"] = "config"): SshHost => ({
  name,
  address,
  from,
});
const saved = (refused: boolean, hosts: ReadonlyArray<string> = []) => ({
  environmentId: homelab,
  label: "homelab-dev",
  hosts,
  refused,
});

it("shows a machine once, with the way through T3 first", () => {
  const known = knownFrom(
    [link],
    [
      host("nas", "nas.lan", "known hosts"),
      host("Homelab-Dev", "10.0.0.2"),
      host("pi", "10.0.0.3"),
    ],
    [],
  );
  expect(known.map(({ name, ways }) => [name, ways.map(({ kind }) => kind)])).toEqual([
    ["homelab-dev", ["link", "ssh"]],
    ["pi", ["ssh"]],
    ["nas", ["ssh"]],
  ]);
});

it("leaves out what works here already, by its name or by one of its addresses", () => {
  const all = [host("homelab-dev", "10.0.0.2"), host("dev", "10.0.0.9"), host("pi", "10.0.0.3")];
  const known = knownFrom([link], all, [saved(false, ["10.0.0.9"])]);
  expect(known.map(({ name }) => name)).toEqual(["pi"]);
});

it("does not take machines behind one address for the same", () => {
  const all = [host("dev", "203.0.113.7"), host("pi", "203.0.113.7"), host("vm", "127.0.0.1")];
  const known = knownFrom([], all, [saved(false, ["dev", "203.0.113.7", "127.0.0.1"])]);
  expect(known.map(({ name }) => name)).toEqual(["pi", "vm"]);
});

it("knows which machine answered behind a name for ssh the last time", () => {
  const seen = { box: homelab };
  expect(knownFrom([], [host("box", "127.0.0.1")], [saved(false)], seen)).toEqual([]);
  expect(knownFrom([link], [host("box", "127.0.0.1")], [], seen)).toMatchObject([
    { name: "homelab-dev", ways: [{ kind: "link" }, { kind: "ssh", host: "box" }] },
  ]);
});

it("does not ask for a machine that is here under a new id, whoever still knows the old one", () => {
  const now = { ...saved(false), environmentId: EnvironmentId.make("homelab-now") };
  const renewed = { homelab: "homelab-now" };
  expect(knownFrom([link], [], [saved(true), now], {}, renewed)).toEqual([]);
  // Without the new one the old one is all there is.
  expect(knownFrom([link], [], [], {}, renewed)).toHaveLength(1);
});

it("keeps one that refuses this client, also when nothing else knows it", () => {
  expect(knownFrom([], [], [saved(true)])).toEqual([
    { id: "link:homelab", name: "homelab-dev", before: true, ways: [] },
  ]);
});

it("does not offer the hosts of forges, and tells addresses apart", () => {
  const known = knownFrom(
    [],
    [
      host("github.com", "github.com", "known hosts"),
      host("work", "git@github.com".slice(4)),
      host("10.0.0.2", "10.0.0.2", "known hosts"),
      host("[10.0.0.3]:2222", "10.0.0.3", "known hosts"),
    ],
    [],
  );
  expect(known.map(({ name }) => name)).toEqual(["10.0.0.2", "10.0.0.3"]);
});
