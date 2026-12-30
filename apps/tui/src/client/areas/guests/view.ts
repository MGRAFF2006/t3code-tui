/** What guests of a thread wrote, and its link, read from the thread. Pure. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGuestShare } from "@t3tools/contracts/guestShare";
import { attachmentsOf } from "../../entries.ts";
import type { GuestRequest, GuestShare } from "./types.ts";

type Shared = { readonly guestShare?: ThreadGuestShare | null | undefined } | null;

export const waitingGuests = (thread: Shared): ReadonlyArray<GuestRequest> =>
  (thread?.guestShare?.messages ?? []).flatMap((message) =>
    message.status === "pending"
      ? [
          {
            kind: "guest" as const,
            id: RuntimeRequestId.make(message.id),
            createdAt: Date.parse(message.submittedAt),
            name: thread?.guestShare?.guestName ?? "Guest",
            text: message.text,
            attachments: attachmentsOf(message.attachments ?? []),
            blocked: null,
          },
        ]
      : [],
  );

export const shareOf = (thread: Shared): GuestShare | null =>
  thread?.guestShare
    ? {
        id: thread.guestShare.id,
        expiresAt: Date.parse(thread.guestShare.expiresAt),
        guest: thread.guestShare.guestName,
      }
    : null;
