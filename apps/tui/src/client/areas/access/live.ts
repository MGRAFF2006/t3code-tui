/** Who may use a machine, as its server lists and changes it. */
import {
  accessUnavailableMessage,
  type AccessClientSession,
  clientSessionName,
  delegatableScopes,
  environmentAccessLists,
  isConnectClientSession,
  pairingLinkUnavailableMessage,
  pairingScopePreset,
  resolveDirectPairingUrl,
} from "@t3tools/client-runtime/environment-access";
import {
  addressLabelText,
  connectionRoutes,
  directAddressKind,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import { createAuthEnvironmentAtoms } from "@t3tools/client-runtime/state/auth";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthAccessWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import { AuthSessionId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { managedCapabilityDenial } from "@t3tools/contracts/managedPolicy";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker } from "../../ask.ts";
import { errorSentence, failure, notConnected } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Access, AccessArea, AccessSession, AccessState } from "./types.ts";

/** An answer holds the code of a link, and so could a failure. */
const QUIET = { reportFailure: false, reportDefect: false } as const;

const sessionOf = (session: AccessClientSession): AccessSession => {
  const { client } = session;
  const name = clientSessionName(session);
  const details = [client.os, client.browser].filter(Boolean).join(" · ");
  return {
    id: session.sessionId,
    name,
    kind: client.deviceType,
    details: details === "" || details === name ? null : details,
    connected: session.connected,
    lastSeen: session.lastConnectedAt === null ? null : Date.parse(session.lastConnectedAt),
    current: session.current,
    scopes: session.scopes,
    connect: isConnectClientSession(session),
  };
};

export function createAccess(services: Asker): AccessArea {
  const { atoms, registry, hostLabel } = services;
  const auth = createAuthEnvironmentAtoms(atoms.runtime);

  /** Every address another device may reach the machine at. This computer's loopback only helps programs here. */
  const addressesOf = (environmentId: EnvironmentId) => {
    const presentation = registry.get(atoms.presentations.presentationAtom(environmentId));
    if (presentation === null) return [];
    const urls = [
      ...(presentation.serverConfig?.directEndpoints ?? []).map((endpoint) => endpoint.httpBaseUrl),
      ...connectionRoutes(presentation.entry).flatMap((route) => routeHttpBaseUrl(route) ?? []),
    ];
    const known = new Map(urls.map((url) => [new URL(url).origin, url]));
    return [...known.values()]
      .map((url) => {
        const { hostname, protocol } = new URL(url);
        return {
          url,
          name: addressLabelText(directAddressKind(hostname), url),
          rank: isLocalLoopbackHost(hostname) ? 2 : protocol === "https:" ? 0 : 1,
        };
      })
      .toSorted((left, right) => left.rank - right.rank);
  };

  return {
    access: (environmentId): Access => {
      const changesAtom = auth.accessChanges({ environmentId, input: null });
      const stateAtom = Atom.make((get): AccessState => {
        const none = { sessions: [], links: [], requests: [] };
        const session = get(atoms.session.sessionStateAtom(environmentId));
        const connected =
          get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";
        if (connected && AsyncResult.isInitial(session))
          return { ...none, loading: true, unavailable: null, noLinks: null };
        const known = AsyncResult.getOrElse(session, () => null);
        const unavailable = accessUnavailableMessage({
          connected,
          session: known,
          sessionFailed: AsyncResult.isFailure(session),
        });
        const noLinks = pairingLinkUnavailableMessage({
          unavailable,
          pairingDenial: managedCapabilityDenial(
            get(atoms.server.configValueAtom(environmentId))?.managedPolicy,
            "remoteClients",
          ),
          canWrite: known !== null && sessionGrantsScope(known, AuthAccessWriteScope),
        });
        if (unavailable !== null) return { ...none, loading: false, unavailable, noLinks };
        const snapshot = AsyncResult.getOrElse(get(changesAtom), () => null);
        if (snapshot === null || snapshot.type !== "snapshot")
          return { ...none, loading: true, unavailable: null, noLinks };
        const lists = environmentAccessLists(snapshot.payload);
        return {
          loading: false,
          unavailable: null,
          noLinks,
          sessions: lists.clientSessions.map(sessionOf),
          links: lists.pairingLinks.map(({ id, label, expiresAt, scopes }) => ({
            id,
            label: label ?? null,
            expiresAt: Date.parse(expiresAt),
            scopes,
          })),
          requests: lists.connectDeviceRequests.flatMap(({ id, connectDeviceRequest }) =>
            connectDeviceRequest === undefined
              ? []
              : [
                  {
                    id,
                    name:
                      connectDeviceRequest.client === undefined
                        ? "A device"
                        : clientSessionName({
                            client: connectDeviceRequest.client,
                            subject: "A device",
                          }),
                    code: connectDeviceRequest.verificationCode,
                  },
                ],
          ),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              sessions: keepRows(before.sessions, next.sessions, ({ id }) => id),
              links: keepRows(before.links, next.links, ({ id }) => id),
            }),
          );
        }),
      );
      return {
        get: state.get,
        subscribe: state.subscribe,
        createLink: async ({ label, access }) => {
          const { unavailable, noLinks } = registry.get(stateAtom);
          const refused = unavailable ?? noLinks;
          if (refused !== null) return failure(refused);
          const host = hostLabel(environmentId);
          const addresses = addressesOf(environmentId);
          if (addresses.length === 0)
            return failure(
              `This client knows no address of ${host} that another device could use.`,
            );
          const session = AsyncResult.getOrElse(
            registry.get(atoms.session.sessionStateAtom(environmentId)),
            () => null,
          );
          const scopes = pairingScopePreset(
            access === "read" ? "read-only" : "standard",
            delegatableScopes(session),
          );
          const made = await runAtomCommand(
            registry,
            auth.createPairingCredential,
            { environmentId, input: { scopes, ...(label?.trim() ? { label: label.trim() } : {}) } },
            QUIET,
          );
          if (made._tag !== "Success")
            return failure(
              isAtomCommandInterrupted(made)
                ? notConnected(host)
                : errorSentence(
                    squashAtomCommandFailure(made),
                    host,
                    "The link could not be made.",
                  ),
            );
          const { id, credential, expiresAt } = made.value;
          return {
            ok: true,
            link: {
              id,
              expiresAt: DateTime.toEpochMillis(expiresAt),
              addresses: addresses.map(({ name, url }) => ({
                name,
                url: resolveDirectPairingUrl(url, credential),
              })),
            },
          };
        },
        revokeLink: (id) =>
          act(
            services,
            auth.revokePairingLink,
            environmentId,
            { id },
            "The link could not be taken back.",
          ),
        revokeSession: async (id) => {
          if (state.get().sessions.find((session) => session.id === id)?.current)
            return failure("This is the client you are using. Remove the machine here instead.");
          return act(
            services,
            auth.revokeClient,
            environmentId,
            { sessionId: AuthSessionId.make(id) },
            "The access could not be taken away.",
          );
        },
        revokeOthers: async () => {
          const revoked = await runAtomCommand(
            registry,
            auth.revokeOtherClients,
            { environmentId, input: null },
            QUIET,
          );
          return revoked._tag === "Success"
            ? { ok: true, count: revoked.value }
            : failure(
                isAtomCommandInterrupted(revoked)
                  ? notConnected(hostLabel(environmentId))
                  : errorSentence(
                      squashAtomCommandFailure(revoked),
                      hostLabel(environmentId),
                      "The access could not be taken away.",
                    ),
              );
        },
        answerRequest: (id, yes) =>
          yes
            ? act(
                services,
                auth.approveConnectDevice,
                environmentId,
                { pairingLinkId: id },
                "The device could not be let in.",
              )
            : act(
                services,
                auth.revokePairingLink,
                environmentId,
                { id },
                "The device could not be turned away.",
              ),
        close: stop,
      };
    },
    renameMachine: (environmentId, name) =>
      act(
        services,
        atoms.server.updateSettings,
        environmentId,
        { patch: { environmentName: name.trim() } },
        "The name could not be saved.",
      ),
    setMachineIcon: (environmentId, icon) =>
      act(
        services,
        atoms.server.updateSettings,
        environmentId,
        { patch: { environmentIcon: icon } },
        "The picture could not be saved.",
      ),
  };
}
