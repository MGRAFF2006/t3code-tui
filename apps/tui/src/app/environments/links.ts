/** On which other machines the agents of one machine may work, and how much they may do there. */
import type { LinkAccess, LinkTarget, MachineLink } from "../../client/areas/links/types.ts";
import type { Machine } from "../../client/areas/machines/types.ts";
import { PERMISSION_NOTES, PERMISSIONS } from "../options/groups.ts";
import { awayWords, isHostAway } from "../place-name.ts";
import type { App, PickRow } from "../types.ts";

/** From the least to the most. */
export const ACCESS: ReadonlyArray<readonly [LinkAccess, name: string, note: string]> = [
  ["read-only", "Read only", "sees threads, starts nothing"],
  ["approval-required", PERMISSIONS["approval-required"], PERMISSION_NOTES["approval-required"]],
  ["auto-accept-edits", PERMISSIONS["auto-accept-edits"], PERMISSION_NOTES["auto-accept-edits"]],
  ["auto", PERMISSIONS.auto, PERMISSION_NOTES.auto],
  ["full-access", PERMISSIONS["full-access"], PERMISSION_NOTES["full-access"]],
];
const nameOf = (access: LinkAccess) => ACCESS.find(([each]) => each === access)![1];

const STATES: Readonly<Record<MachineLink["state"], string>> = {
  works: "works",
  silent: "does not answer",
  failing: "fails",
  expired: "expired",
};

export function openLinks(app: App, { environmentId, label }: Machine): void {
  const links = app.client.machineLinks(environmentId);
  const stop = links.subscribe(() => app.redraw("data"));
  /** The links are needed until what was chosen is done. */
  let working = 0;
  let isOpen = true;
  let stopWhenFree = () => {};
  const finish = () => {
    if (isOpen || working > 0) return;
    stop();
    links.close();
  };
  const act = (...given: Parameters<App["act"]>) => {
    working += 1;
    return app.act(...given).finally(() => {
      working -= 1;
      finish();
    });
  };

  const chooseAccess = (name: string, target: LinkTarget, again: () => void = () => {}) =>
    app.open({
      kind: "choose",
      title: `What may agents on ${label} do on ${name}?`,
      answers: ACCESS.map(([access, words, note], index) => ({
        key: String(index + 1),
        label: words.padEnd(18),
        note,
        run: () =>
          void act(() => links.link(target, access), {
            busy: `Linking ${name}`,
            say: `Agents on ${label} may work on ${name} now: ${words}.`,
            inForm: true,
          }).then((ok) => {
            if (!ok && app.isFree()) again();
          }),
      })),
    });
  const askCode = (address: string) =>
    app.open({
      kind: "ask",
      title: `Code for ${new URL(address).hostname}`,
      fleeting: true,
      about: "Run `t3 pair` there. The code works once.",
      placeholder: "The code it printed",
      enter: "go on",
      run: (code) => {
        if (code.trim() === "") return "Without a code that machine lets nobody in.";
        queueMicrotask(() =>
          // A refused code is spent, but the address was right or can be seen again.
          chooseAccess(new URL(address).hostname, { address, code: code.trim() }, () =>
            byCode(address),
          ),
        );
        return null;
      },
    });
  const byCode = (before = "") =>
    app.open({
      kind: "ask",
      title: "Address of the other machine",
      fleeting: true,
      placeholder: "https://homelab.example.ts.net",
      text: before,
      enter: "go on",
      run: (typed) => {
        const address = typed.trim();
        if (!URL.canParse(address))
          return "This is not an address. It starts with http:// or https://";
        queueMicrotask(() => askCode(address));
        return null;
      },
    });
  const openLink = (link: MachineLink) =>
    app.open({
      kind: "choose",
      title: `${label} to ${link.label}`,
      text: [`${nameOf(link.access)}.`, link.note].filter(Boolean).join(" "),
      answers: [
        {
          key: "1",
          label: "Renew it, or change what they may do",
          run: () => chooseAccess(link.label, { environmentId: link.environmentId }),
        },
        {
          key: "x",
          label: "Remove the link",
          note: "agents here can no longer work there",
          run: () =>
            void act(() => links.unlink(link.environmentId), {
              say: `${label} and ${link.label} are no longer linked in this direction.`,
            }),
        },
      ],
    });

  app.open({
    kind: "pick",
    title: `Where agents on ${label} may work too`,
    placeholder: "Type to filter",
    enter: "choose",
    get empty() {
      const { loading, unavailable, problem } = links.get();
      if (isHostAway(app, environmentId)) return awayWords({ label });
      return unavailable ?? problem ?? (loading ? "Loading" : "Nothing matches.");
    },
    rows: (query): ReadonlyArray<PickRow> => {
      const { links: known, choices, unavailable, loading } = links.get();
      if (unavailable !== null || (loading && known.length === 0)) return [];
      const rows: ReadonlyArray<PickRow> = [
        ...known.map((link) => ({
          key: `link:${link.environmentId}`,
          title: link.label,
          bold: true,
          note: nameOf(link.access),
          right: link.note ?? STATES[link.state],
          run: () => openLink(link),
        })),
        ...choices
          .filter(({ linked }) => !linked)
          .map(({ environmentId: id, label: name, ready, why }) => ({
            key: `choice:${id}`,
            title: `Link ${name}`,
            disabled: ready ? null : (why ?? "It cannot be linked now."),
            run: () => chooseAccess(name, { environmentId: id }),
          })),
        { key: "code", title: "Link a machine by its address and a code", run: () => byCode() },
      ];
      const typed = query.trim().toLowerCase();
      return rows.filter(({ title }) => title.toLowerCase().includes(typed));
    },
    closed: () => {
      isOpen = false;
      // What was chosen begins right after this sheet is gone, and may ask more first.
      stopWhenFree = app.whenFree(() => {
        stopWhenFree();
        finish();
      });
    },
  });
}
