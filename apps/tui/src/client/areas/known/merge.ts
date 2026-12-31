/** One row for each machine, however many know it. Pure. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SshHost } from "../machines/types.ts";
import type { KnownMachine, KnownWay } from "./types.ts";

export interface LinkedName {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly through: EnvironmentId;
  readonly throughLabel: string;
}
export interface SavedMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** Hosts of its addresses, and what `ssh` calls it. */
  readonly hosts: ReadonlyArray<string>;
  /** Saved, and it does not let this client in any more. */
  readonly refused: boolean;
}

/** Everybody has these in `known_hosts`, and nobody runs T3 Code there. */
const FORGES = new Set([
  "github.com",
  "ssh.github.com",
  "gitlab.com",
  "altssh.gitlab.com",
  "bitbucket.org",
  "altssh.bitbucket.org",
  "codeberg.org",
  "git.sr.ht",
  "ssh.dev.azure.com",
  "vs-ssh.visualstudio.com",
  "aur.archlinux.org",
]);
const LOOPBACK = /^(?:127\.|localhost$|::1$)/u;
const isAddress = (host: string) => /^[\d.]+$|:/u.test(host);
/** `Homelab-Dev.tail1234.ts.net` and `homelab-dev` are the same machine, `10.0.0.2` and `10.0.0.3` are not. */
const shortNames = (host: string): ReadonlyArray<string> => {
  const name = host.trim().toLowerCase().replace(/\.$/u, "");
  return isAddress(name) || !name.includes(".") ? [name] : [name, name.split(".")[0]!];
};
const names = (hosts: ReadonlyArray<string>) => new Set(hosts.flatMap(shortNames));
const share = (some: ReadonlySet<string>, others: ReadonlySet<string>) =>
  [...some].some((name) => others.has(name));

/** How a host of `known_hosts` with a port is written: `[nas]:2222`. */
const bare = (name: string) => /^\[?([^\]]+?)\]?:\d+$/u.exec(name)?.[1] ?? name;

export function knownFrom(
  linked: ReadonlyArray<LinkedName>,
  hosts: ReadonlyArray<SshHost>,
  saved: ReadonlyArray<SavedMachine>,
  /** Which machine answered behind a name for `ssh` the last time. */
  seen: Readonly<Record<string, string>> = {},
  /** The id a machine that was set up anew has now, for the one it had. */
  renewed: Readonly<Record<string, string>> = {},
): ReadonlyArray<KnownMachine> {
  const works = saved.filter(({ refused }) => !refused);
  const isHere = (id: EnvironmentId) =>
    works.some(({ environmentId }) => environmentId === id || environmentId === renewed[id]);
  const isSaved = (ids: ReadonlySet<string>) =>
    works.some(({ label, hosts: own }) => share(ids, names([label, ...own])));
  const found = new Map<
    string,
    { name: string; before: boolean; names: Set<string>; ways: Array<KnownWay> }
  >();
  for (const { environmentId, label, hosts: own, refused } of saved)
    if (refused && !isHere(environmentId))
      found.set(`link:${environmentId}`, {
        name: label,
        before: true,
        names: names([label, ...own]),
        ways: [],
      });
  for (const { environmentId, label, through, throughLabel } of linked) {
    if (isHere(environmentId)) continue;
    const id = `link:${environmentId}`;
    const row = found.get(id) ?? { name: label, before: false, names: names([label]), ways: [] };
    row.ways.push({ kind: "link", through, throughLabel });
    found.set(id, row);
  }
  // Several machines can stand behind one address, each at a port of its own, and `ssh` alone knows which. Once too often
  // in the list is better than missing.
  const behind = (address: string) =>
    LOOPBACK.test(address) ||
    hosts.filter((one) => one.from === "config" && one.address === address).length > 1;
  for (const { name, address, from } of hosts) {
    const host = bare(name);
    if (FORGES.has(host.toLowerCase()) || FORGES.has(address.toLowerCase())) continue;
    const ids = names(behind(address) ? [host] : [host, address]);
    const environmentId = Object.hasOwn(seen, name) ? seen[name] : undefined;
    if (isSaved(ids) || works.some((one) => one.environmentId === environmentId)) continue;
    const way: KnownWay = {
      kind: "ssh",
      host: name,
      address,
      from: from === "config" ? "config" : "used before",
    };
    const row =
      found.get(`link:${environmentId}`) ??
      [...found.values()].find((one) => share(ids, one.names));
    // Two names of the SSH configuration can lead to one machine as different people, so each stays.
    if (row && !row.ways.some(({ kind }) => kind === "ssh")) row.ways.push(way);
    else if (!row)
      found.set(`ssh:${name}`, { name: host, before: false, names: new Set(), ways: [way] });
  }
  const rank = ({ before, ways }: { before: boolean; ways: ReadonlyArray<KnownWay> }) =>
    before || ways.some(({ kind }) => kind === "link")
      ? 0
      : ways[0]?.kind === "ssh" && ways[0].from === "config"
        ? 1
        : 2;
  return [...found]
    .map(([id, { name, before, ways }]): KnownMachine => ({ id, name, before, ways }))
    .toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
