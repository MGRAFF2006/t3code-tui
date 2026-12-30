/** "Share with guest": a link for one person without an account, and all links there are. */
import type { GuestShare, SharedThreads } from "../../client/areas/guests/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import { until } from "../format.ts";
import { copyKey, createPeek } from "../masked.ts";
import { openSetting } from "../preferences/actions.ts";
import { needing } from "../rights.ts";
import type { App } from "../types.ts";
import type { Conversation, Desk } from "./types.ts";

const deskOf = (app: App): Desk | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation).desk : null;
};
const isSame = (one: ThreadRef, other: ThreadRef) =>
  one.environmentId === other.environmentId && one.threadId === other.threadId;

/** An expired link stays on the thread until somebody ends it. */
const works = ({ expiresAt }: GuestShare, now: number) => expiresAt === null || expiresAt > now;

/** `Shared until Thursday 14:02, Jonas has it open` for the rule above the box. */
export function shareWords(share: GuestShare | null | undefined, now: number): string | null {
  if (!share || !works(share, now)) return null;
  const end = share.expiresAt === null ? "" : ` ${until(share.expiresAt, now)}`;
  return `Shared${end}${share.guest === null ? "" : ` with ${share.guest}`}`;
}

/** The link of this thread. The open page knows it, for others every machine is asked. */
async function shareOf(app: App, ref: ThreadRef): Promise<Pick<GuestShare, "guest"> | null> {
  const desk = deskOf(app);
  if (desk && isSame(desk.ref, ref)) {
    const { share } = desk.handle.get();
    return share && works(share, app.clock.now()) ? share : null;
  }
  const { shares } = await app.client.sharedThreads();
  return shares.find((share) => isSame(share.ref, ref)) ?? null;
}

/** The link is a key: it only stands on the screen for a moment, when somebody asks for it. */
function showLink(app: App, url: string, expiresAt: number): void {
  const peek = createPeek(app);
  app.open({
    kind: "text",
    title: "A link for your guest",
    status: `For one guest, ${until(expiresAt, app.clock.now())}`,
    foot: () => "It cannot be shown again later. A new link ends this one.",
    keys: [
      { key: "c", label: "copy it", run: () => copyKey(app, url) },
      { key: "l", label: "show for a moment", run: peek.show },
    ],
    lines: (width) => paragraph(peek.of(url), width),
  });
}

async function share(app: App, ref: ThreadRef): Promise<void> {
  const [check, old] = await app.busy(
    "Looking whether this can be shared",
    Promise.all([app.client.canShare(ref), shareOf(app, ref)]),
  );
  if (!check.ok) return cannotShare(app, ref, check);
  const also = old?.guest ? `, also for ${old.guest}, who has it open` : "";
  app.open({
    kind: "choose",
    title: old ? "Make a new link for a guest?" : "Share this thread with a guest?",
    text: [
      ...(old ? [`The old link stops working at once${also}.`] : []),
      "The guest sees everything in this thread, also what commands print. What they write waits until you send it. The link works for one guest and ends after 24 hours.",
    ].join(" "),
    answers: [
      { key: "n", label: "Do not share it", run: () => {} },
      {
        key: "y",
        label: "Make the link and copy it",
        run: () =>
          void app.busy("Making the link", app.client.shareThread(ref)).then((made) => {
            if (!made.ok) return app.fail(made.message);
            showLink(app, made.url, made.expiresAt);
            copyKey(app, made.url);
          }),
      },
    ],
  });
}

function cannotShare(
  app: App,
  ref: ThreadRef,
  { message, missing }: Extract<Awaited<ReturnType<App["client"]["canShare"]>>, { ok: false }>,
): void {
  const way =
    missing === "setting"
      ? {
          label: "Open the settings",
          run: () => openSetting(app, `machine:${ref.environmentId}`, "guestSharingEnabled"),
        }
      : missing === "connect"
        ? { label: "Open the environments", run: () => app.table.run("page.environments") }
        : missing === "waiting messages"
          ? { label: "Go to the guest's message", run: () => app.openThread(ref) }
          : null;
  if (way === null) return app.fail(message);
  app.open({
    kind: "choose",
    title: "This cannot be shared yet",
    text: message,
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      { key: "1", ...way },
    ],
  });
}

const end = (app: App, ref: ThreadRef, shareId: string) =>
  app.act(() => app.client.stopSharing(ref, shareId), { say: "The link no longer works." });

function openShared(app: App): void {
  let found: SharedThreads | null = null;
  const load = () =>
    void app.client.sharedThreads().then((shared) => {
      found = shared;
      app.redraw();
    });
  load();
  const about = (share: SharedThreads["shares"][number]) =>
    app.open({
      kind: "choose",
      title: share.title,
      text: share.guest === null ? "Nobody has opened the link yet." : `${share.guest} opened it.`,
      answers: [
        { key: "1", label: "Open the thread", run: () => app.openThread(share.ref) },
        { key: "2", label: "End the link", run: () => void end(app, share.ref, share.shareId) },
      ],
    });
  app.open({
    kind: "pick",
    title: "Shared threads",
    placeholder: "Type to filter",
    long: true,
    enter: "choose",
    emptyFor: () => (found === null ? "Loading" : "No thread is shared."),
    rows: (query) => {
      const wanted = query.trim().toLowerCase();
      const now = app.clock.now();
      return [
        ...(found?.shares ?? [])
          .filter(({ title, guest }) => `${title} ${guest ?? ""}`.toLowerCase().includes(wanted))
          .map((share) => ({
            key: share.shareId,
            title: share.title,
            note: `${share.guest ?? "not opened yet"}  ${share.hostLabel}`,
            right: share.expiresAt === null ? "" : until(share.expiresAt, now),
            run: () => about(share),
          })),
        ...(found?.problems ?? []).map(({ hostLabel, message }) => ({
          key: `problem:${hostLabel}`,
          title: hostLabel,
          disabled: message,
          run: () => {},
        })),
      ];
    },
  });
}

export const shareActions = needing(
  {
    "thread.share": ["access:write", "orchestration:read"],
    "thread.stopSharing": "orchestration:operate",
  },
  [
    {
      id: "thread.share",
      name: "Share with guest",
      terms: ["link", "invite", "teammate", "watch"],
      on: "thread",
      when: (app) => app.target() !== null,
      run: (app) => {
        const row = app.target();
        if (row) void share(app, row.ref);
      },
    },
    {
      id: "thread.stopSharing",
      name: "Stop sharing",
      terms: ["guest", "link", "revoke", "end"],
      on: "thread",
      where: ["conversation"],
      when: (app) => deskOf(app)?.handle.get().share != null,
      run: (app) => {
        const desk = deskOf(app);
        const now = desk?.handle.get().share;
        if (desk && now) void end(app, desk.ref, now.id);
      },
    },
    {
      id: "app.shared",
      name: "Shared threads",
      terms: ["guest", "links", "invite"],
      run: openShared,
    },
  ],
);
