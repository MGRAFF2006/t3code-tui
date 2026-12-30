/** Links between machines, and threads that move over them. The servers do the work; this client brings the codes. */
import {
  linkFailureMessage,
  linkFormInput,
  peerLinkStatusText,
} from "@t3tools/client-runtime/link-form";
import {
  type LinkableMachine,
  linkableMachines,
  linkedEnvironmentsUnavailable,
  linkRequestAnswerInput,
  linkRequestFailureMessage,
} from "@t3tools/client-runtime/link-request";
import {
  createPeerLinkEnvironmentAtoms,
  createThreadHandoffEnvironmentAtoms,
  peerLinkHealth,
  threadCanMoveNow,
  threadCanStartHandoff,
} from "@t3tools/client-runtime/state/peerLinks";
import { createPeerPairingCodeCommand } from "@t3tools/client-runtime/state/peerPairingCode";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker, askQuery } from "../../ask.ts";
import { done, errorSentence, failure, notConnected } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Failure, Result, ThreadRef } from "../../types.ts";
import type {
  LinkAccess,
  LinkArea,
  LinkChoice,
  LinksState,
  LinkTarget,
  MachineLink,
  MachineLinks,
} from "./types.ts";
import { openOffers } from "./view.ts";

/** A failed link holds the request, and with it the code. */
const QUIET = { reportFailure: false, reportDefect: false } as const;
const STATES = {
  reachable: "works",
  unreachable: "silent",
  failing: "failing",
  expired: "expired",
} as const;

const PASTE = "Run `t3 pair` there and paste its address and code.";

export function createLinks(services: Asker): LinkArea {
  const { atoms, registry, hostLabel } = services;
  const peers = createPeerLinkEnvironmentAtoms(atoms.runtime);
  const moves = createThreadHandoffEnvironmentAtoms(atoms.runtime);
  const mint = createPeerPairingCodeCommand(atoms.runtime);

  const machinesFor = (
    get: Atom.AtomContext | { <A>(atom: Atom.Atom<A>): A },
    environmentId: EnvironmentId,
    links: Parameters<typeof linkableMachines>[0]["links"],
  ) =>
    linkableMachines({
      environments: [...get(atoms.presentations.presentationsAtom)].map(([id, presentation]) => ({
        ...presentation,
        environmentId: id,
      })),
      threadEnvironmentId: environmentId,
      links,
      connect: new Map(),
    });
  const grants = (
    get: { <A>(atom: Atom.Atom<A>): A },
    environmentId: EnvironmentId,
    scope: typeof AuthAccessReadScope | typeof AuthAccessWriteScope,
  ) => {
    const session = AsyncResult.getOrElse(
      get(atoms.session.sessionStateAtom(environmentId)),
      () => null,
    );
    return session !== null && sessionGrantsScope(session, scope);
  };
  const choiceOf = (machine: LinkableMachine, mayMint: boolean): LinkChoice => {
    const why = !machine.connected
      ? `${machine.label} is not connected.`
      : machine.urls.length === 0
        ? `This client only reaches ${machine.label} in a way another machine cannot use. ${PASTE}`
        : mayMint
          ? null
          : `This client may not give out access to ${machine.label}. ${PASTE}`;
    return {
      environmentId: machine.environmentId,
      label: machine.label,
      linked: machine.linked,
      ready: why === null,
      why,
    };
  };

  /** Where the link goes, with a code for it. A code is only made for a machine this client reaches itself. */
  const pairingFor = async (
    from: EnvironmentId,
    target: LinkTarget,
    access: LinkAccess,
  ): Promise<
    | {
        readonly ok: true;
        readonly machine: LinkableMachine | null;
        readonly address: string;
        readonly code: string;
      }
    | Failure
  > => {
    if ("address" in target)
      return target.address.trim() === "" || target.code.trim() === ""
        ? failure("Enter the address and the code.")
        : { ok: true, machine: null, address: target.address.trim(), code: target.code.trim() };
    const get = <A>(atom: Atom.Atom<A>) => registry.get(atom);
    const machine = machinesFor(get, from, []).find(
      ({ environmentId }) => environmentId === target.environmentId,
    );
    if (!machine) return failure("This machine is not saved here any more.");
    const { why } = choiceOf(machine, grants(get, machine.environmentId, AuthAccessWriteScope));
    if (why !== null) return failure(why);
    const minted = await runAtomCommand(
      registry,
      mint,
      { environmentId: machine.environmentId, input: access },
      QUIET,
    );
    if (minted._tag === "Success")
      return { ok: true, machine, address: machine.urls[0]!, code: minted.value };
    return failure(
      isAtomCommandInterrupted(minted)
        ? notConnected(machine.label)
        : linkRequestFailureMessage(squashAtomCommandFailure(minted)),
    );
  };

  const projectionOf = ({ environmentId, threadId }: ThreadRef) =>
    registry.get(atoms.threads.stateAtom(environmentId, threadId));
  const offerOf = (ref: ThreadRef, id: string) => {
    const state = AsyncResult.getOrElse(projectionOf(ref), () => null);
    const data = state && "data" in state && state.data._tag === "Some" ? state.data.value : null;
    return data ? openOffers(data).find((item) => item.id === id) : undefined;
  };

  const start = async (
    ref: ThreadRef,
    input: Omit<Parameters<typeof moves.start.run>[1]["input"], "threadId">,
  ): Promise<Result> =>
    act(
      services,
      moves.start,
      ref.environmentId,
      { ...input, threadId: ref.threadId },
      "The thread could not be moved.",
    );

  return {
    machineLinks: (environmentId): MachineLinks => {
      const listAtom = peers.list({ environmentId, input: {} });
      const canReadAtom = Atom.make((get) => grants(get, environmentId, AuthAccessReadScope));
      const stateAtom = Atom.make((get): LinksState => {
        const presentation = get(atoms.presentations.presentationAtom(environmentId));
        const connected = presentation?.connection.phase === "connected";
        const session = get(atoms.session.sessionStateAtom(environmentId));
        const empty = { loading: false, problem: null, links: [], choices: [] };
        if (connected && AsyncResult.isInitial(session))
          return { ...empty, loading: true, unavailable: null };
        const unavailable = linkedEnvironmentsUnavailable({
          saved: presentation !== null,
          connected,
          canRead: get(canReadAtom),
          config: presentation?.serverConfig,
        });
        if (unavailable !== null) return { ...empty, unavailable };
        const listed = get(listAtom);
        const links = AsyncResult.getOrElse(listed, () => null)?.links ?? null;
        const now = DateTime.nowUnsafe();
        return {
          loading: links === null && !AsyncResult.isFailure(listed),
          problem:
            AsyncResult.isFailure(listed) && !listed.waiting
              ? errorSentence(
                  Cause.squash(listed.cause),
                  hostLabel(environmentId),
                  "The links could not be read.",
                )
              : null,
          unavailable: null,
          links: (links ?? []).map((link): MachineLink => {
            const health = peerLinkHealth(link, now);
            return {
              environmentId: link.environmentId,
              label: link.label,
              access: link.access,
              state: STATES[health.kind],
              note:
                health.kind === "reachable" && health.expiresInDays === null
                  ? null
                  : peerLinkStatusText(health),
              addresses: link.urls,
              expiresAt: DateTime.toEpochMillis(link.expiresAt),
            };
          }),
          choices: machinesFor(get, environmentId, links ?? []).map((machine) =>
            choiceOf(machine, grants(get, machine.environmentId, AuthAccessWriteScope)),
          ),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      return {
        get: state.get,
        subscribe: state.subscribe,
        link: async (target, access) => {
          const pairing = await pairingFor(environmentId, target, access);
          if (!pairing.ok) return pairing;
          const { machine, address, code } = pairing;
          const input = linkFormInput({ machine, needsAddress: false }, { address, access }, code);
          if (input === null) return failure("Enter the address and the code.");
          const linked = await runAtomCommand(
            registry,
            peers.link,
            { environmentId, input },
            QUIET,
          );
          if (linked._tag === "Success") return done;
          return failure(
            isAtomCommandInterrupted(linked)
              ? notConnected(hostLabel(environmentId))
              : linkFailureMessage(squashAtomCommandFailure(linked)),
          );
        },
        unlink: (other) =>
          act(
            services,
            peers.unlink,
            environmentId,
            { environmentId: other },
            "The link could not be removed.",
          ),
        refresh: () => registry.refresh(listAtom),
        close: stop,
      };
    },
    handOffTargets: async (ref) => {
      const shell = registry.get(atoms.threadShells.threadShellAtom(ref));
      if (shell !== null && !threadCanStartHandoff(shell.handoff))
        return failure("This thread is being moved already, or it has moved.");
      if (shell !== null && !threadCanMoveNow(shell))
        return failure("A thread can only be moved while nothing runs or waits in it.");
      const query = moves.options({
        environmentId: ref.environmentId,
        input: { threadId: ref.threadId },
      });
      // A failed or old answer would come back from the cache.
      registry.refresh(query);
      const answer = await askQuery(
        services,
        query,
        ref.environmentId,
        "The linked machines could not be asked.",
      );
      if (!answer.ok) return answer;
      return {
        ok: true,
        targets: answer.value.options.map((option) => ({
          environmentId: option.environmentId,
          label: option.label,
          blocked: option.projectSelectionRequired === true ? null : option.reason,
          projects:
            option.projectSelectionRequired === true
              ? // Without a say of the other machine, what this client knows of it itself.
                (
                  option.projectChoices ??
                  registry
                    .get(atoms.projects.projectsAtom)
                    .filter(({ environmentId }) => environmentId === option.environmentId)
                ).map(({ id, title, workspaceRoot }) => ({ id, title, path: workspaceRoot }))
              : null,
        })),
      };
    },
    handOff: (ref, environmentId, projectId) =>
      start(ref, { environmentId, ...(projectId === undefined ? {} : { projectId }) }),
    stopHandOff: ({ environmentId, threadId }) =>
      act(services, moves.cancel, environmentId, { threadId }, "The move could not be stopped."),
    takeOver: ({ environmentId, threadId }) =>
      act(services, moves.adopt, environmentId, { threadId }, "This did not work."),
    answerOffer: async (ref, id, answer) => {
      const item = offerOf(ref, id);
      if (!item) return failure("This is already answered.");
      const { environmentId } = ref;
      if (item.type === "handoff_request") {
        if (answer.type === "decline")
          return act(
            services,
            moves.cancel,
            environmentId,
            { threadId: ref.threadId, turnItemId: item.id },
            "The offer could not be declined.",
          );
        if (answer.type !== "move") return failure("The agent asked to move this thread.");
        return start(ref, {
          environmentId: answer.environmentId,
          turnItemId: item.id,
          ...(answer.projectId === undefined ? {} : { projectId: answer.projectId }),
        });
      }
      if (answer.type === "move") return failure("The agent asked for a link.");
      let input = answer.type === "decline" ? linkRequestAnswerInput(item, answer) : null;
      if (answer.type === "link") {
        if (item.url !== undefined && !("address" in answer.target))
          return failure(`The agent named an address. ${PASTE}`);
        const pairing = await pairingFor(environmentId, answer.target, answer.access);
        if (!pairing.ok) return pairing;
        input = linkRequestAnswerInput(item, {
          type: "link",
          target: pairing.machine ?? { url: pairing.address },
          access: answer.access,
          pairingCode: pairing.code,
        });
      }
      if (input === null) return failure("Enter the address and the code.");
      const answered = await runAtomCommand(
        registry,
        peers.answerRequest,
        { environmentId, input },
        QUIET,
      );
      if (answered._tag === "Success") return done;
      return failure(
        isAtomCommandInterrupted(answered)
          ? notConnected(hostLabel(environmentId))
          : linkRequestFailureMessage(squashAtomCommandFailure(answered)),
      );
    },
  };
}
