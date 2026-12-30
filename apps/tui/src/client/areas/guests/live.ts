/** Guest links by T3's rules. The link itself passes through once and is kept nowhere. */
import { createCloudLinkStateAtom } from "@t3tools/client-runtime/cloud-link";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationReadScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import {
  type EnvironmentId,
  GuestMessageId,
  GuestShareId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { managedCapabilityDenial } from "@t3tools/contracts/managedPolicy";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, askQuery, type Asker } from "../../ask.ts";
import { commandResult, failure, notConnected } from "../../errors.ts";
import type { ThreadRef } from "../../types.ts";
import type { GuestActions, GuestArea, SharingCheck } from "./types.ts";
import { waitingGuests } from "./view.ts";

/** The answer holds the link, and so could a defect. */
const SECRET = { reportFailure: false, reportDefect: false } as const;

export function guestActions(
  services: Asker,
  { environmentId, threadId }: ThreadRef,
  projection: () => OrchestrationV2ThreadProjection | null,
): GuestActions {
  const { atoms } = services;
  const resolve = async (id: string, decision: "send" | "dismiss") =>
    waitingGuests(projection()?.thread ?? null).some((message) => message.id === id)
      ? act(
          services,
          atoms.commands.resolveGuestMessage,
          environmentId,
          { threadId, guestMessageId: GuestMessageId.make(id), decision },
          decision === "send"
            ? "The guest's message could not be sent."
            : "The guest's message could not be dismissed.",
        )
      : failure("This message was answered already.");
  return {
    sendGuest: (id) => resolve(id, "send"),
    dismissGuest: (id) => resolve(id, "dismiss"),
  };
}

export function createGuests(services: Asker): GuestArea {
  const { atoms, registry, hostLabel } = services;
  const { server } = atoms;
  const cloudLink = createCloudLinkStateAtom(atoms.runtime);
  const no = (
    missing: Extract<SharingCheck, { ok: false }>["missing"],
    message: string,
  ): SharingCheck => ({ ok: false, missing, message });
  const connected = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";

  const canShare = async ({ environmentId, threadId }: ThreadRef): Promise<SharingCheck> => {
    const host = hostLabel(environmentId);
    const config = registry.get(server.configValueAtom(environmentId));
    if (!connected(environmentId) || config === null) return no(null, notConnected(host));
    if (managedCapabilityDenial(config.managedPolicy, "connect") !== undefined)
      return no(null, `${config.managedPolicy?.organization ?? "A policy"} does not allow it.`);
    // What this client may do is only known after it was read once.
    await askQuery(services, atoms.session.sessionStateAtom(environmentId), environmentId, "");
    if (!registry.get(server.createGuestShare.permissionAtom(environmentId)))
      return no(
        "permission",
        `This client may not share threads of ${host}. Pair it again with more access.`,
      );
    if (!config.settings.guestSharingEnabled)
      return no(
        "setting",
        `Guest links are off on ${host}. Turn on "Guest links" in its settings.`,
      );
    const linkAtom = cloudLink(environmentId);
    registry.refresh(linkAtom);
    const link = await askQuery(services, linkAtom, environmentId, "");
    if (link.ok && link.value !== null && !(link.value.linked && link.value.linkRevoked !== true))
      return no(
        "connect",
        `A guest comes over T3 Connect, which ${host} does not use. Run \`t3 connect link\` there.`,
      );
    const shell = registry.get(atoms.threadShells.threadShellAtom({ environmentId, threadId }));
    if ((shell?.source.pendingGuestMessageCount ?? 0) > 0)
      return no(
        "waiting messages",
        "A guest waits for an answer here. Send or dismiss their messages before you make a new link.",
      );
    return { ok: true };
  };

  return {
    canShare,
    shareThread: async (ref) => {
      const allowed = await canShare(ref);
      if (!allowed.ok) return failure(allowed.message);
      const { environmentId, threadId } = ref;
      const made = await runAtomCommand(
        registry,
        server.createGuestShare,
        { environmentId, input: { threadId } },
        SECRET,
      );
      if (made._tag === "Success")
        return {
          ok: true,
          url: made.value.url,
          expiresAt: Date.parse(made.value.share.expiresAt),
        };
      const said = commandResult(
        made,
        hostLabel(environmentId),
        "The link could not be made. Try again.",
      );
      return said.ok ? failure("The link could not be made. Try again.") : said;
    },
    stopSharing: ({ environmentId, threadId }, shareId) =>
      act(
        services,
        atoms.commands.closeGuestShare,
        environmentId,
        { threadId, shareId: GuestShareId.make(shareId) },
        "Sharing could not be stopped.",
      ),
    sharedThreads: async () => {
      const hosts = [...registry.get(atoms.catalog.catalogValueAtom).entries.keys()].filter(
        (environmentId) => {
          const session = AsyncResult.getOrElse(
            registry.get(atoms.session.sessionStateAtom(environmentId)),
            () => null,
          );
          return (
            connected(environmentId) &&
            session !== null &&
            sessionGrantsScope(session, AuthOrchestrationReadScope)
          );
        },
      );
      const answers = await Promise.all(
        hosts.map(async (environmentId) => {
          const query = server.guestShares({ environmentId, input: {} });
          const lists =
            registry.get(server.configValueAtom(environmentId))?.environment.capabilities
              .guestShareList === true;
          if (lists) registry.refresh(query);
          return {
            environmentId,
            hostLabel: hostLabel(environmentId),
            answer: lists
              ? await askQuery(
                  services,
                  query,
                  environmentId,
                  "Its shared threads could not be read.",
                )
              : failure("This T3 Code is too old to list its shared threads."),
          };
        }),
      );
      return {
        shares: answers
          .flatMap(({ environmentId, hostLabel: host, answer }) =>
            answer.ok
              ? answer.value.shares.map((share) => ({
                  ref: { environmentId, threadId: share.threadId as ThreadId },
                  shareId: share.shareId as string,
                  title: share.title,
                  hostLabel: host,
                  guest: share.guestName,
                  expiresAt: share.expiresAt === undefined ? null : Date.parse(share.expiresAt),
                }))
              : [],
          )
          .toSorted((left, right) => (right.expiresAt ?? 0) - (left.expiresAt ?? 0)),
        problems: answers.flatMap(({ hostLabel: host, answer }) =>
          answer.ok ? [] : [{ hostLabel: host, message: answer.message }],
        ),
      };
    },
  };
}
