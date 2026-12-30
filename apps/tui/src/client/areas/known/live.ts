/** Machines that are known and not used here, and how one of them is connected without a link that somebody copies. */
import {
  type ConnectionCatalogEntry,
  ConnectionOnboarding,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import { fetchRemoteEnvironmentDescriptor } from "@t3tools/client-runtime/environment";
import { connectLinkedEnvironment } from "@t3tools/client-runtime/linked-thread";
import { createPeerLinkEnvironmentAtoms } from "@t3tools/client-runtime/state/peerLinks";
import {
  createRuntimeCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";
import type { PeerLinkClientPairingResult } from "@t3tools/contracts/peerLink";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { commandResult, errorSentence } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import { SshFinder } from "../machines/ssh.ts";
import { parseSshTarget } from "../machines/target.ts";
import type { SshHost } from "../machines/types.ts";
import { knownFrom, type LinkedName, type SavedMachine } from "./merge.ts";
import type { Remote } from "./remote.ts";
import { runSetup, type SetupRun } from "./setup.ts";
import type {
  KnownArea,
  KnownMachine,
  KnownMachinesState,
  Setup,
  SetupFailure,
  SetupFailureKind,
} from "./types.ts";

/** A failure can hold what was typed or a one-time code. */
const QUIET = { reportFailure: false, reportDefect: false } as const;
const PROBE_MS = 3_000;
const BY_LINK = "`t3 pair` there prints a link that works.";

/** Who answers at an address. */
interface Answer {
  readonly environmentId: string;
  readonly label: string;
  readonly protocol: number;
}

export function createKnown(services: Asker): KnownArea & {
  /** For a host that somebody typed or chose, known or not. */
  readonly connectSsh: (host: string) => Setup;
} {
  const { atoms, registry, hostLabel } = services;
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
  /** Only a question that everybody may ask. Nothing secret goes to an address before it answered this. */
  const ask = createRuntimeCommand(atoms.runtime, {
    label: "tui:who-is-there",
    execute: (httpBaseUrl: string) =>
      fetchRemoteEnvironmentDescriptor({ httpBaseUrl }).pipe(
        Effect.timeoutOption(PROBE_MS),
        Effect.map(
          Option.map(({ environmentId, label, orchestrationProtocolVersion }): Answer => ({
            environmentId,
            label,
            protocol: orchestrationProtocolVersion ?? 1,
          })),
        ),
      ),
  });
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

  const whoIs = async (address: string): Promise<Answer | null> => {
    const answer = await runAtomCommand(registry, ask, address, QUIET);
    return answer._tag === "Success" ? Option.getOrNull(answer.value) : null;
  };
  const versions = (
    name: string,
    { protocol }: Answer,
  ): Pick<SetupFailure, "kind" | "text" | "older"> | null =>
    protocol === ORCHESTRATION_PROTOCOL_VERSION
      ? null
      : protocol < ORCHESTRATION_PROTOCOL_VERSION
        ? {
            kind: "versions",
            text: `T3 Code on ${name} is too old for this program. Update it there with \`t3 update\`.`,
            older: "there",
          }
        : {
            kind: "versions",
            text: `T3 Code on ${name} is newer than this program. Update this one with \`t3-tui update\`.`,
            older: "here",
          };

  const savedAtom = Atom.make((get): ReadonlyArray<SavedMachine> => {
    const { entries } = get(atoms.catalog.catalogValueAtom);
    return [...entries].map(([environmentId, entry]) => ({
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
  const listAtom = Atom.make((get): KnownMachinesState => {
    const hosts = get(hostsAtom);
    return {
      loading: hosts === null || !get(atoms.catalog.catalogValueAtom).isReady,
      machines: knownFrom(get(linkedAtom), hosts ?? [], get(savedAtom)),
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
    // T3's own order: the addresses are asked together, and the first that is this machine gets the code.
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
        pairing = { ...result.value, urls: [...new Set([...result.value.urls, ...own])] };
        setup.step("link", `Trying ${name}`);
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
          QUIET,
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
    if (asked?.type === "unsupported")
      return fail(...whyUnsupported(asked.reason, throughLabel, name), { addresses });
    if (notPaired !== null) return fail("no access", notPaired, { addresses });
    const other = all.find(
      ([, answer]) => answer !== null && answer.environmentId !== environmentId,
    );
    if (other)
      return fail("other machine", `At ${other[0]} is ${other[1]!.label}, not ${name}.`, {
        addresses: [other[0]],
        left: ["by link"],
      });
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
      return answer.ok
        ? fallback
        : answer.message.replace(/^Could not reach T3 Code over SSH: /u, "");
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
        const version = remote?.idleVersion ?? NEWEST;
        const isThere = remote?.idleVersion != null;
        const yes = await setup.ask({
          kind: isThere ? "start" : "install",
          machine: name,
          command: "t3 serve",
          version,
          folder: isThere ? null : `~/.t3/runtime/versions/${version}`,
        });
        if (!yes) return;
        const words = isThere ? "Starting" : `Installing and starting`;
        if (!setup.step("ssh", `${words} T3 Code ${version} on ${name}`)) return;
        await runAtomCommand(registry, allowStart, { target, version }, QUIET);
        const started = await runAtomCommand(registry, registerSsh, { target }, cancellable);
        if (started._tag === "Success") return setup.done(started.value);
        await runAtomCommand(registry, allowStart, { target, version: null }, QUIET);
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
      if (expected !== null && answer.environmentId !== expected)
        return fail("other machine", `Over SSH this is ${answer.label}, not ${name}.`, {
          left: ["by link"],
        });
      const environmentId = EnvironmentId.make(answer.environmentId);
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
          QUIET,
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

  /** The first address in the order of the list that is this machine. They are asked together. */
  async function firstReached(
    setup: SetupRun,
    name: string,
    environmentId: EnvironmentId,
    remote: Remote | null,
  ): Promise<string | null> {
    const addresses = remote?.addresses ?? [];
    if (addresses.length === 0 || !setup.step("ssh", `Trying ${name} without SSH`)) return null;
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
      await bySsh(setup, target, machine);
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
            }),
          );
        }),
      );
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: readHosts,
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

  function whyNoPairing(
    result: Parameters<typeof isAtomCommandInterrupted>[0],
    through: string,
    name: string,
  ): { readonly kind: SetupFailureKind; readonly text: string } {
    if (isAtomCommandInterrupted(result))
      return { kind: "other", text: `${through} is not connected any more.` };
    const error: unknown = squashAtomCommandFailure(result as never);
    const reason =
      typeof error === "object" && error !== null && "reason" in error ? error.reason : null;
    if (reason === "unknown_link" || reason === "expired")
      return { kind: "not linked", text: `${through} is not linked to ${name} any more.` };
    if (reason === "disabled")
      return { kind: "refused", text: `${through} may not use its links to other machines.` };
    if (reason === "unreachable")
      return { kind: "out of its reach", text: `${through} does not reach ${name} now.` };
    return {
      kind: "other",
      text: errorSentence(error, through, `${through} could not get access to ${name}.`),
    };
  }
}

const whyUnsupported = (
  reason: Extract<PeerLinkClientPairingResult, { type: "unsupported" }>["reason"],
  through: string,
  name: string,
): readonly [SetupFailureKind, string] => {
  switch (reason) {
    case "link_access":
      return [
        "narrow link",
        `The link from ${through} to ${name} is too narrow to give access to others.`,
      ];
    case "version":
      return ["old there", `T3 Code on ${name} is too old to give access this way.`];
    case "refused":
      return ["refused", `${name} does not let other machines give access.`];
    case "unreachable":
      return ["out of its reach", `${through} does not reach ${name} now.`];
  }
};

function addressesOf(entry: ConnectionCatalogEntry): ReadonlyArray<string> {
  return connectionRoutes(entry).flatMap((route) => {
    const url = routeHttpBaseUrl(route);
    // The end of a tunnel is an address of this computer.
    return url === null || /^(?:127\.|localhost$|\[::1\]$)/u.test(new URL(url).hostname)
      ? []
      : [new URL(url).origin];
  });
}
function hostsOf(entry: ConnectionCatalogEntry): ReadonlyArray<string> {
  return [
    ...addressesOf(entry).map((url) => new URL(url).hostname.replace(/^\[|\]$/gu, "")),
    ...connectionRoutes(entry).flatMap(({ profile }) => {
      const saved = Option.getOrNull(profile);
      return saved?._tag === "SshConnectionProfile"
        ? [saved.target.alias, saved.target.hostname]
        : [];
    }),
  ];
}
