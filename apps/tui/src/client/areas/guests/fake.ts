// oxlint-disable effecttsgo/global-date -- a plain fake outside any Effect runtime
import { GuestMessageId, GuestShareId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGuestShare } from "@t3tools/contracts/guestShare";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { FakeThread } from "../../fake-thread.ts";
import type { Host, ThreadRef } from "../../types.ts";
import type { GuestArea, SharingCheck } from "./types.ts";
import { shareOf, waitingGuests } from "./view.ts";

const DAY = 86_400_000;
const ok = { ok: true } as const;
type Refusal = Extract<SharingCheck, { ok: false }>;

export interface GuestControls {
  /** A guest opens the link and writes. Shares the thread first if nobody did. */
  readonly guestWrites: (ref: ThreadRef, name: string, text: string) => void;
  /** Why nothing can be shared from now on, or null when it can. */
  readonly refuseSharing: (why: Refusal | null) => void;
}
interface Held {
  readonly ref: ThreadRef;
  readonly title: string;
  readonly thread: FakeThread;
}

const shareIn = (thread: FakeThread) => thread.projection.thread.guestShare ?? null;
const put = (thread: FakeThread, guestShare: ThreadGuestShare | null) =>
  void thread.configure({ guestShare });

export function fakeGuests(
  simulation: Simulation,
  world: {
    readonly now: number;
    readonly hosts: () => ReadonlyArray<Host>;
    readonly threads: () => ReadonlyArray<Held>;
    readonly changed: (ref: ThreadRef) => void;
  },
): { readonly area: GuestArea; readonly controls: GuestControls } {
  let refusal: Refusal | null = null;
  let made = 0;
  const find = ({ environmentId, threadId }: ThreadRef) =>
    world
      .threads()
      .find(({ ref }) => ref.environmentId === environmentId && ref.threadId === threadId);
  const open = (thread: FakeThread): ThreadGuestShare => {
    made += 1;
    const share: ThreadGuestShare = {
      id: GuestShareId.make(`share-${made}`),
      host: "fake.example",
      createdAt: new Date(world.now).toISOString(),
      expiresAt: new Date(world.now + DAY).toISOString(),
      guestName: null,
      messages: [],
    };
    put(thread, share);
    return share;
  };
  const check = (ref: ThreadRef): SharingCheck =>
    refusal ??
    (waitingGuests(find(ref)?.thread.projection.thread ?? null).length > 0
      ? {
          ok: false,
          missing: "waiting messages",
          message:
            "A guest waits for an answer here. Send or dismiss their messages before you make a new link.",
        }
      : ok);
  return {
    area: {
      canShare: async (ref) => {
        const checked = await simulation.act("canShare", ref.environmentId, () => check(ref));
        return checked.ok || "missing" in checked ? checked : { ...checked, missing: null };
      },
      shareThread: (ref) =>
        simulation.act("shareThread", ref.environmentId, () => {
          const allowed = check(ref);
          const held = find(ref);
          if (!allowed.ok) return fail(allowed.message);
          if (!held) return fail("This thread is not here any more.");
          const { id, expiresAt } = open(held.thread);
          world.changed(ref);
          return {
            ok: true as const,
            url: `https://fake.example/guest#FAKE-${id}`,
            expiresAt: Date.parse(expiresAt),
          };
        }),
      stopSharing: (ref, shareId) =>
        simulation.act("stopSharing", ref.environmentId, () => {
          const held = find(ref);
          if (held && shareIn(held.thread)?.id === shareId) {
            put(held.thread, null);
            world.changed(ref);
          }
          return ok;
        }),
      sharedThreads: async () => ({
        shares: world.threads().flatMap(({ ref, title, thread }) => {
          const share = shareOf(thread.projection.thread);
          return share
            ? [
                {
                  ref,
                  shareId: share.id,
                  title,
                  hostLabel:
                    world.hosts().find((host) => host.environmentId === ref.environmentId)?.label ??
                    "",
                  guest: share.guest,
                  expiresAt: share.expiresAt,
                },
              ]
            : [];
        }),
        problems: [],
      }),
    },
    controls: {
      refuseSharing: (why) => {
        refusal = why;
      },
      guestWrites: (ref, name, text) => {
        const held = find(ref);
        if (!held) return;
        const share = shareIn(held.thread) ?? open(held.thread);
        put(held.thread, {
          ...share,
          guestName: name,
          messages: [
            ...share.messages,
            {
              id: GuestMessageId.make(`guest-message-${(made += 1)}`),
              text,
              status: "pending",
              submittedAt: new Date(world.now).toISOString(),
            },
          ],
        });
        world.changed(ref);
      },
    },
  };
}

/** Takes a message off the waiting ones. null when it does not wait any more. */
export function answerFakeGuest(
  thread: FakeThread,
  id: string,
  status: "sent" | "dismissed",
): { readonly name: string; readonly text: string } | null {
  const share = shareIn(thread);
  const message = share?.messages.find((one) => one.id === id && one.status === "pending");
  if (!share || !message) return null;
  put(thread, {
    ...share,
    messages: share.messages.map((one) => (one === message ? { ...one, status } : one)),
  });
  return { name: share.guestName ?? "Guest", text: message.text };
}
