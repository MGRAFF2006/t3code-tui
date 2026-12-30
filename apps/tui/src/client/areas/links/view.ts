/** Offers and moves, read from a thread. Pure. */
import {
  linkDestination,
  linkRequestDefaultAccess,
  type LinkRequestItem,
} from "@t3tools/client-runtime/link-request";
import type { HandoffRequestItem } from "@t3tools/client-runtime/handoff-request";
import { threadAwaitsAdoption } from "@t3tools/client-runtime/state/peerLinks";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { HandOff, Offer } from "./types.ts";

type Shown = Pick<OrchestrationV2ThreadProjection, "visibleTurnItems">;

/** Only the thread that was asked can answer; a fork shows the same request without its own say. */
export const openOffers = ({
  visibleTurnItems,
}: Shown): ReadonlyArray<LinkRequestItem | HandoffRequestItem> =>
  visibleTurnItems.flatMap(({ item, visibility }) =>
    visibility === "local" &&
    ((item.type === "link_request" && item.linkStatus === "pending") ||
      (item.type === "handoff_request" && item.handoffStatus === "pending"))
      ? [item]
      : [],
  );

export const offersOf = (thread: Shown): ReadonlyArray<Offer> =>
  openOffers(thread).map((item) =>
    item.type === "link_request"
      ? {
          kind: "link",
          id: item.id,
          reason: item.reason,
          address: item.url === undefined ? null : linkDestination(item.url),
          // Beside an address the machine is only what answered there, which anyone can claim.
          suggested: item.url === undefined ? (item.environmentId ?? null) : null,
          access: linkRequestDefaultAccess(item),
        }
      : {
          kind: "move",
          id: item.id,
          suggested: item.environmentId ?? null,
          prompt: item.continuationPrompt ?? null,
        },
  );

const STATES = {
  pending: "waiting",
  departing: "moving",
  departed: "moved",
  failed: "failed",
} as const;

export function handOffOf(thread: OrchestrationV2ThreadProjection["thread"]): HandOff | null {
  const { handoff } = thread;
  if (handoff != null)
    return {
      state: STATES[handoff.state],
      machine: handoff.label,
      ref:
        handoff.state === "departed"
          ? { environmentId: handoff.environmentId, threadId: handoff.threadId }
          : null,
      problem: handoff.state === "failed" ? handoff.lastError : null,
    };
  return threadAwaitsAdoption(thread)
    ? { state: "limited", machine: thread.linkOrigin?.label ?? "", ref: null, problem: null }
    : null;
}
