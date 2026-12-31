/** Machines that are known and not used here, and how one of them is connected without a link that somebody copies. */
import { ConnectionOnboarding } from "@t3tools/client-runtime/connection";
import { connectLinkedEnvironment } from "@t3tools/client-runtime/linked-thread";
import { createPeerLinkEnvironmentAtoms } from "@t3tools/client-runtime/state/peerLinks";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";
import type { PeerLinkClientPairingResult } from "@t3tools/contracts/peerLink";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { askQuery, type Asker } from "../../ask.ts";
import { commandResult, failure } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import { type Answer, createWhoIs } from "../../who.ts";
import { SshFinder } from "../machines/ssh.ts";
import { parseSshTarget } from "../machines/target.ts";
import type { SshHost } from "../machines/types.ts";
import { createInClear } from "./in-clear.ts";
import { knownFrom, type LinkedName, type SavedMachine } from "./merge.ts";
import { offerFor, type Remote } from "./remote.ts";
import { createSeen } from "./seen.ts";
import { isSameName, sameMachine, whyOutOfReach } from "./same.ts";
import { runSetup, type SetupRun } from "./setup.ts";
import type {
  KnownArea,
  KnownMachine,
  KnownMachinesState,
  Setup,
  SetupFailure,
  SetupFailureKind,
} from "./types.ts";
import { addressesOf, hostsOf, versions, whyNoPairing, whyUnsupported } from "./words.ts";

/** A failure can hold what was typed or a one-time code. */
const QUIET = { reportFailure: false, reportDefect: false } as const;
/** Whether others in the network could read along: 0 or 1, to sort by. */
const inClear = (address: string) =>
  Number(
    address.startsWith("http:") &&
      !/^(?:127\.|localhost$|\[::1\]$)/u.test(new URL(address).hostname),
  );
const LOOPBACK = /^https?:\/\/(?:127\.|localhost\b|\[::1\])/u;
const BY_LINK = "`t3 pair` there prints a link that works.";

export function createKnown(
  services: Asker,
  folder: string,
  /** Whether its T3 runs on this computer. */
  isLocal: (environmentId: EnvironmentId) => boolean,
): KnownArea & {
  /** For a host that somebody typed or chose, known or not. */
  readonly connectSsh: (host: string) => Setup;
} {
  const { atoms, registry, hostLabel } = services;
  const seen = createSeen(folder);
  const { renewed } = atoms;
  /** The machine that was chosen is the one that is there now. */
  const isAnew = (before: string | null, now: string) => {
    if (before !== null && before !== now) registry.set(renewed.atom, renewed.with(before, now));
  };
  const peers = createPeerLinkEnvironmentAtoms(atoms.runtime);
  const onboarding = ConnectionOnboarding.ConnectionOnboarding;
  const pair = createRuntimeCommand(atoms.runtime, {
    label: "tui:pair-known",
    execute: (input: ConnectionOnboarding.PairingConnectionInput) =>
      onboarding.pipe(Effect.flatMap((service) => service.registerPairing(input))),
  });
  const registerSsh = createRuntimeCommand(atoms.runtime, {
    label: "tui:add-ssh",
    execute: (input: ConnectionOnboarding.SshConnectionInput) =>
      onboarding.pipe(Effect.flatMap((service) => service.registerSsh(input))),
  });
  const whoIs = createWhoIs(services);
  const look = createRuntimeCommand(atoms.runtime, {
    label: "tui:ssh-look",
    execute: Effect.fn("TuiKnown.look")(function* (typed: DesktopSshEnvironmentTarget) {
      // `ssh` knows the user and the port of an alias. What was typed wins.
      const known = yield* Effect.promise(() => import("../machines/ssh-hosts.ts")).pipe(
        Effect.flatMap(({ resolveHost }) => resolveHost(typed.alias)),
      );
      const target = {
        ...known,
        username: typed.username ?? known.username,
        port: typed.port ?? known.port,
      };
      return { target, ...(yield* (yield* SshFinder).look(target)) };
    }),
  });
  const codeOver = createRuntimeCommand(atoms.runtime, {
    label: "tui:ssh-code",
    execute: (target: DesktopSshEnvironmentTarget) =>
      SshFinder.pipe(Effect.flatMap((finder) => finder.code(target))),
  });
  const release = createRuntimeCommand(atoms.runtime, {
    label: "tui:ssh-release",
    execute: (claim: string) => SshFinder.pipe(Effect.flatMap((finder) => finder.release(claim))),
  });
  const allowStart = createRuntimeCommand(atoms.runtime, {
    label: "tui:ssh-allow-start",
    execute: ({
      target,
      version,
    }: {
      readonly target: DesktopSshEnvironmentTarget;
      readonly version: string | null;
    }) => SshFinder.pipe(Effect.flatMap((finder) => finder.allowStart(target, version))),
  });

  const savedAtom = Atom.make((get): ReadonlyArray<SavedMachine> => {
    const { entries } = get(atoms.catalog.catalogValueAtom);
    const old = get(atoms.outlivedAtom);
    const here = [...entries].filter(([environmentId]) => !old.has(environmentId));
    return here.map(([environmentId, entry]) => ({
      environmentId,
      label: entry.target.label,
      hosts: hostsOf(entry),
      refused: get(atoms.presentations.connectionPhaseAtom(environmentId)) === "error",
    }));
  });
  const linkedAtom = Atom.make((get): ReadonlyArray<LinkedName> => {
    const { entries } = get(atoms.catalog.catalogValueAtom);
    return [...entries.keys()].flatMap((through) => {
      const config = get(atoms.server.configValueAtom(through));
      if (
        get(atoms.presentations.connectionPhaseAtom(through)) !== "connected" ||
        config?.environment.capabilities.peerLinks !== true
      )
        return [];
      // Names alone. The list with the state of each link would make that T3 contact all of them.
      const names = AsyncResult.getOrElse(
        get(peers.names({ environmentId: through, input: {} })),
        () => null,
      );
      return (names?.links ?? []).map(({ environmentId, label }) => ({
        environmentId,
        label,
        through,
        throughLabel: hostLabel(through),
      }));
    });
  });
  const hostsAtom = Atom.make<ReadonlyArray<SshHost> | null>(null).pipe(Atom.keepAlive);
  const readHosts = () =>
    void import("../machines/ssh-hosts.ts")
      .then(({ knownHosts }) => knownHosts())
      .then((hosts) => registry.set(hostsAtom, hosts ?? []));
  const clear = createInClear(services, seen.atom, async (host, expectedEnvironmentId) => {
    const typed = parseSshTarget(host);
    if (typeof typed === "string") return failure(typed);
    const no = `${host} gave no access over SSH.`;
    const looked = await runAtomCommand(registry, look, typed, QUIET);
    if (looked._tag !== "Success") return commandResult(looked, host, no);
    const { target, tunnel } = looked.value;
    try {
      const input = { target, expectedEnvironmentId };
      return commandResult(await runAtomCommand(registry, registerSsh, input, QUIET), host, no);
    } finally {
      if (tunnel?.claim != null) await runAtomCommand(registry, release, tunnel.claim, QUIET);
    }
  });
  const listAtom = Atom.make((get): KnownMachinesState => {
    const hosts = get(hostsAtom);
    return {
      loading: hosts === null || !get(atoms.catalog.catalogValueAtom).isReady,
      machines: knownFrom(
        get(linkedAtom),
        hosts ?? [],
        get(savedAtom),
        get(seen.atom),
        get(renewed.atom),
      ),
      inClear: get(clear.atom),
    };
  });

  /** What is left to try after `used` did not work. */
  const leftFor = (machine: KnownMachine | null, used: "link" | "ssh"): SetupFailure["left"] => [
    ...(machine?.ways.some(({ kind }) => kind === "ssh") && used === "link"
      ? ["ssh" as const]
      : []),
    ...(machine?.ways.some(({ kind }) => kind === "link") && used === "ssh"
      ? ["link" as const]
      : []),
    "by link",
  ];

  async function byLink(
    setup: SetupRun,
    machine: KnownMachine,
    link: Extract<KnownMachine["ways"][number], { kind: "link" }>,
  ): Promise<void> {
    const { through, throughLabel } = link;
    const { name } = machine;
    const environmentId = EnvironmentId.make(machine.id.replace(/^link:/u, ""));
    const left = leftFor(machine, "link");
    const fail = (
      kind: SetupFailureKind,
      text: string,
      more: Partial<Pick<SetupFailure, "addresses" | "older" | "left">> = {},
    ) => setup.fail({ kind, text, addresses: [], older: null, left, ...more });

    // What this client may do there is only known after it was read once.
    await askQuery(services, atoms.session.sessionStateAtom(through), through, "");
    if (!setup.running()) return;
    if (!registry.get(peers.pairClient.permissionAtom(through)))
      return fail(
        "no right",
        `Your access to ${throughLabel} does not include giving access to others.`,
      );
    if (!setup.step("link", `Asking ${throughLabel} for access to ${name}`)) return;
    const answers = new Map<string, Answer | null>();
    let refused: { readonly kind: SetupFailureKind; readonly text: string } | null = null;
    let pairing: PeerLinkClientPairingResult | null = null;
    let notPaired: string | null = null;
    // T3's own order, but encrypted before plain: they are asked together, and the first that is this machine gets the code.
    const outcome = await connectLinkedEnvironment({
      label: name,
      requestPairing: async () => {
        const result = await runAtomCommand(
          registry,
          peers.pairClient,
          { environmentId: through, input: { environmentId } },
          { ...QUIET, signal: setup.signal },
        );
        if (result._tag !== "Success") {
          refused = whyNoPairing(result, throughLabel, name);
          return null;
        }
        const entry = registry.get(atoms.catalog.catalogValueAtom).entries.get(environmentId);
        const own = entry ? addressesOf(entry) : [];
        const urls = [...new Set([...result.value.urls, ...own])];
        pairing = { ...result.value, urls: urls.toSorted((a, b) => inClear(a) - inClear(b)) };
        if (pairing.type === "credential") setup.step("link", `Trying ${name}`);
        return pairing;
      },
      reaches: async (address) => {
        const answer = await whoIs(address);
        answers.set(address, answer);
        return answer?.environmentId === environmentId && versions(name, answer) === null;
      },
      pair: async ({ host, pairingCode }) => {
        if (!setup.running()) return false;
        const result = await runAtomCommand(
          registry,
          pair,
          { host, pairingCode, expectedEnvironmentId: environmentId },
          { ...QUIET, signal: setup.signal },
        );
        if (result._tag === "Success") return true;
        const said = commandResult(result, name, `${name} did not accept the access.`);
        notPaired = said.ok ? null : said.message;
        return false;
      },
    });
    if (!setup.running()) return;
    if (outcome.type === "connected") return setup.done(environmentId);
    const why = refused as { readonly kind: SetupFailureKind; readonly text: string } | null;
    if (why !== null) return fail(why.kind, why.text);
    const asked = pairing as PeerLinkClientPairingResult | null;
    const all = [...answers];
    const addresses = all.map(([address]) => address);
    const own = all.find(([, answer]) => answer?.environmentId === environmentId);
    const old = own?.[1] ? versions(name, own[1]) : null;
    if (old !== null) return fail(old.kind, old.text, { addresses, older: old.older, left: [] });
    if (asked?.type === "unsupported" && asked.reason === "unreachable") {
      // An address of the T3 in between itself leads somewhere else from here, unless that is this computer.
      const isHere = isLocal(through);
      const reachable = asked.urls.filter((url) => isHere || !LOOPBACK.test(url));
      const text = whyOutOfReach({
        through: throughLabel,
        name,
        environmentId,
        answered: await Promise.all(reachable.map((url) => whoIs(url))),
        hasSsh: left.includes("ssh"),
      });
      return fail("out of its reach", text, { addresses });
    }
    if (asked?.type === "unsupported")
      return fail(...whyUnsupported(asked.reason, throughLabel, name), { addresses });
    if (notPaired !== null) return fail("no access", notPaired, { addresses });
    const other = all.find(
      ([, answer]) => answer !== null && answer.environmentId !== environmentId,
    );
    if (other)
      return isSameName(other[1]!.label, name)
        ? fail(
            "other machine",
            `${name} was set up anew, and ${throughLabel} only knows the one from before. Its link there leads nowhere any more.`,
            { addresses: [other[0]] },
          )
        : fail(
            "other machine",
            `At ${other[0]} is ${other[1]!.label}, which is another machine than ${name}.`,
            { addresses: [other[0]], left: ["by link"] },
          );
    return fail(
      "no answer",
      addresses.length === 0
        ? `${throughLabel} got access for you, but it knows no address of ${name}.`
        : `${throughLabel} got access for you, but ${addresses.join(" and ")} ${addresses.length === 1 ? "does" : "do"} not answer from this computer.`,
      { addresses },
    );
  }

  async function bySsh(
    setup: SetupRun,
    typed: DesktopSshEnvironmentTarget,
    machine: KnownMachine | null,
    host: string,
  ): Promise<void> {
    const name = machine?.name ?? typed.alias;
    const left = leftFor(machine, "ssh");
    const expected = machine?.id.startsWith("link:") ? machine.id.replace(/^link:/u, "") : null;
    const fail = (
      kind: SetupFailureKind,
      text: string,
      more: Partial<Pick<SetupFailure, "addresses" | "older" | "left">> = {},
    ) => setup.fail({ kind, text, addresses: [], older: null, left, ...more });
    /** An error of our gateway is a whole sentence already. */
    const said = (result: Parameters<typeof commandResult>[0], fallback: string) => {
      const answer = commandResult(result, name, fallback);
      if (answer.ok) return fallback;
      const text = answer.message.replace(/^Could not reach T3 Code over SSH: /u, "");
      return /backend readiness|readiness probe/iu.test(text)
        ? `SSH works, but T3 Code on ${name} does not answer through it.`
        : text;
    };
    const cancellable = { ...QUIET, signal: setup.signal };

    if (!setup.step("ssh", `Looking for T3 Code on ${name}`)) return;
    const looked = await runAtomCommand(registry, look, typed, cancellable);
    if (looked._tag !== "Success") {
      if (setup.running()) fail("ssh", said(looked, `${name} could not be reached over SSH.`));
      return;
    }
    const { target, remote, tunnel } = looked.value;
    const letGo = () =>
      tunnel?.claim == null
        ? Promise.resolve()
        : runAtomCommand(registry, release, tunnel.claim, QUIET);
    try {
      if (!setup.running()) return;
      if (tunnel === null) {
        if (remote?.elsewhere)
          return fail(
            "no access",
            `T3 Code does not run on ${name}, and its files are not in the usual folder there. Start it there with \`t3 serve\`.`,
          );
        const { NEWEST } = await import("../machines/ssh-gateway.ts");
        const { version, installs } = offerFor(
          { idleVersion: remote?.idleVersion ?? null, wrote: remote?.wrote ?? null },
          NEWEST,
        );
        const yes = await setup.ask({
          kind: installs ? "install" : "start",
          machine: name,
          command: "t3 serve",
          version,
          folder: installs ? `~/.t3/runtime/versions/${version}` : null,
          hasData: remote?.hasData === true,
        });
        if (!yes) return;
        const words = installs ? "Installing and starting" : "Starting";
        if (!setup.step("ssh", `${words} T3 Code ${version} on ${name}`)) return;
        const allowed = await runAtomCommand(registry, allowStart, { target, version }, QUIET);
        if (allowed._tag !== "Success") {
          if (setup.running())
            fail("other", said(allowed, "This computer could not note your yes."));
          return;
        }
        const started = await runAtomCommand(registry, registerSsh, { target }, cancellable);
        if (started._tag === "Success") {
          registry.set(seen.atom, seen.with(host, started.value));
          isAnew(expected, started.value);
          return setup.done(started.value);
        }
        // An earlier yes still counts.
        await runAtomCommand(registry, allowStart, { target, version: allowed.value }, QUIET);
        if (setup.running())
          fail("no access", said(started, `T3 Code could not be started on ${name}.`));
        return;
      }
      const answer = await whoIs(tunnel.httpBaseUrl);
      if (!setup.running()) return;
      if (answer === null)
        return fail("no access", `T3 Code on ${name} does not answer. It may still be starting.`);
      const old = versions(name, answer);
      if (old !== null) return fail(old.kind, old.text, { older: old.older, left: [] });
      const found = sameMachine({
        expected,
        name,
        host,
        answer,
        seen: registry.get(seen.atom),
        renewed: registry.get(renewed.atom),
      });
      if (found === "ask" && !(await setup.ask({ kind: "anew", machine: name, host }))) return;
      if (found === "other")
        return fail(
          "other machine",
          `The host ${host} leads to ${answer.label}, which is another machine than ${name}. Look at its address in your SSH settings, or connect ${name} by a link.`,
          { left: ["by link"] },
        );
      const environmentId = EnvironmentId.make(answer.environmentId);
      registry.set(seen.atom, seen.with(host, environmentId));
      isAnew(expected, environmentId);
      const address = await firstReached(setup, name, environmentId, remote);
      if (!setup.running()) return;
      if (address !== null) {
        if (!setup.step("ssh", `Signing in to ${name} at ${new URL(address).host}`)) return;
        const code = await runAtomCommand(registry, codeOver, target, cancellable);
        if (code._tag !== "Success") {
          if (setup.running()) fail("no access", said(code, `${name} gave no access.`));
          return;
        }
        const paired = await runAtomCommand(
          registry,
          pair,
          { host: address, pairingCode: code.value, expectedEnvironmentId: environmentId },
          cancellable,
        );
        if (paired._tag === "Success") return setup.done(environmentId);
        // It answered a moment ago. The tunnel works in any case.
      }
      if (!setup.step("ssh", `Signing in to ${name} through SSH`)) return;
      const registered = await runAtomCommand(
        registry,
        registerSsh,
        { target, expectedEnvironmentId: environmentId },
        cancellable,
      );
      if (registered._tag === "Success") setup.done(registered.value);
      else if (setup.running()) fail("no access", said(registered, `${name} gave no access.`));
    } finally {
      await letGo();
    }
  }

  /**
   * An address that needs no tunnel. Whoever chose SSH counts on nobody reading along, and what answers in plain http only has
   * to name an ID that is no secret. Where T3 Code listens in plain as well, a client can move there by itself later, so
   * such a machine keeps the tunnel too.
   */
  async function firstReached(
    setup: SetupRun,
    name: string,
    environmentId: EnvironmentId,
    remote: Remote | null,
  ): Promise<string | null> {
    const addresses = remote?.addresses ?? [];
    if (addresses.length === 0 || addresses.some((address) => !address.startsWith("https:")))
      return null;
    if (!setup.step("ssh", `Trying ${name} without SSH`)) return null;
    const answers = addresses.map((address) => whoIs(address));
    for (const [index, answer] of answers.entries())
      if ((await answer)?.environmentId === environmentId) return addresses[index]!;
    return null;
  }

  const startSsh = (host: string, machine: KnownMachine | null) =>
    runSetup(async (setup) => {
      const target = parseSshTarget(host);
      if (typeof target === "string")
        return setup.fail({
          kind: "ssh",
          text: target,
          addresses: [],
          older: null,
          left: leftFor(machine, "ssh"),
        });
      await bySsh(setup, target, machine, host);
    });

  return {
    connectSsh: (host) => startSsh(host, null),
    knownMachines: () => {
      if (registry.get(hostsAtom) === null) readHosts();
      const state = createSignal(registry.get(listAtom));
      const stop = registry.subscribe(listAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              machines: keepRows(before.machines, next.machines, ({ id }) => id),
              inClear: keepRows(before.inClear, next.inClear, ({ environmentId: id }) => id),
            }),
          );
        }),
      );
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: readHosts,
        toTunnel: clear.toTunnel,
        close: stop,
      };
    },
    connectKnown: (id, wanted) => {
      const machine = registry.get(listAtom).machines.find((one) => one.id === id) ?? null;
      const way = machine?.ways.find(({ kind }) => wanted === undefined || kind === wanted);
      if (machine && way?.kind === "ssh") return startSsh(way.host, machine);
      return runSetup(async (setup) => {
        if (machine && way?.kind === "link") return byLink(setup, machine, way);
        setup.fail({
          kind: "other",
          text: machine
            ? `Nothing here knows a way to ${machine.name}. ${BY_LINK}`
            : "This machine is not known here any more.",
          addresses: [],
          older: null,
          left: ["by link"],
        });
      });
    },
  };
}
