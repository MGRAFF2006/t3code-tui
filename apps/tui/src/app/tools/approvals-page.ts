/** What runs without asking: the permissions new threads begin with, and what somebody allowed for good. */
import type { ToolApproval } from "../../client/areas/tools/types.ts";
import type { Host } from "../../client/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import { connectedHosts } from "../machine-list.ts";
import { changeSetting } from "../preferences/change.ts";
import { machineSource } from "../preferences/machines.ts";
import type { Scope, Setting } from "../preferences/types.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { toolsOf } from "./known.ts";
import { hostPlace } from "../place-name.ts";

const SAME = "fold:same";
/** What each of the four lets happen, for somebody who has never seen the word. */
const MEANS: Readonly<Record<string, string>> = {
  Supervised: "Asks before every command and every change of a file.",
  "Auto-accept edits": "Changes files without asking, and asks before anything else.",
  Auto: "The agent decides itself what is harmless enough not to ask.",
  "Full access": "Runs every command and changes every file without asking.",
};

export interface ApprovalsPage extends Page {
  readonly approval: () => ToolApproval | null;
  readonly locked: () => string | null;
  readonly takeBack: () => void;
  readonly canSwitch: () => boolean;
  readonly switchHost: () => void;
}

export function createApprovalsPage(app: App, start: Host): ApprovalsPage {
  let host = start;
  let isOpen = false;
  const tools = () => toolsOf(app, { host, project: null });
  const machineKey = () => `machine:${host.environmentId}`;
  /** The machine and its projects, each with its permissions once they are known. */
  const places = (): ReadonlyArray<{ readonly scope: Scope; readonly setting: Setting }> =>
    machineSource(app)
      .filter(({ key }) => key === machineKey() || key.startsWith(`project:${host.environmentId}:`))
      .flatMap((scope) => {
        const setting = scope.settings().find(({ id }) => id === "defaultRuntimeMode");
        return setting ? [{ scope, setting }] : [];
      });
  const placeOf = () => places().find(({ scope }) => scope.key === list.mark()) ?? null;
  const approval = () =>
    tools()
      .get()
      .approvals.find(({ id }) => id === list.mark()) ?? null;

  const items = (): ReadonlyArray<Item> => {
    const { loading, problem, approvals } = tools().get();
    if (loading || problem !== null)
      return [{ kind: "heading", text: problem ?? `Asking ${host.label}` }];
    const all = places();
    const rowOf = ({ scope, setting }: (typeof all)[number]): Item => ({
      kind: "row",
      key: scope.key,
      icon: null,
      title: scope.name,
      tone: "normal",
      columns: [quiet(""), { text: setting.value, style: setting.changed ? { bold: true } : {} }],
    });
    const own = all.filter(({ scope, setting }) => scope.key === machineKey() || setting.changed);
    const same = all.filter((place) => !own.includes(place));
    return [
      { kind: "heading", text: "Permissions of new threads" },
      ...own.map(rowOf),
      ...(same.length > 0
        ? [
            {
              kind: "fold" as const,
              key: SAME,
              label: `${count(same.length, "project")} as ${host.label} says`,
              open: isOpen,
            },
            ...(isOpen ? same.map(rowOf) : []),
          ]
        : []),
      {
        kind: "heading",
        text:
          approvals.length === 0
            ? "Nothing is always allowed. p on a request of Codex does it."
            : "Always allowed, until taken back",
      },
      ...approvals.map(({ id, title, projectTitle, agent }): Item => ({
        kind: "row",
        key: id,
        icon: null,
        title,
        tone: "normal",
        columns: [quiet(projectTitle), quiet(agent)],
      })),
      { kind: "heading", text: "What agents allow by themselves is not known here." },
    ];
  };

  const page: ApprovalsPage = {
    key: "approvals",
    approval,
    locked: () => tools().get().locked,
    takeBack: () => {
      const now = approval();
      if (now)
        void app.act(() => tools().forgetApproval(now.id), {
          say: `${now.agent} asks again the next time.`,
          // T3 lets nobody but the agent's own request allow it. An undo must not reach what was done before.
          undo: async () => ({
            ok: false,
            message: `Only p on the next request of ${now.agent} allows it again.`,
          }),
        });
    },
    canSwitch: () =>
      connectedHosts(app).some(({ environmentId }) => environmentId !== host.environmentId),
    switchHost: () =>
      app.open({
        kind: "pick",
        title: "What runs without asking on",
        placeholder: "A machine",
        enter: "show",
        rows: (query) =>
          connectedHosts(app)
            .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
            .map((each) => ({
              key: each.environmentId,
              title: each.label,
              bold: each.environmentId === host.environmentId,
              run: () => {
                host = each;
                app.redraw();
              },
            })),
      }),
    title: () => ({ text: "Without asking", where: hostPlace(app, host), always: true }),
    places: () => ["approvals", "read"],
    marked: () => [...(approval() ? ["approval"] : []), "approvals"],
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      ...(approval()
        ? ["approvals.takeBack"]
        : [
            {
              id: "page.enter",
              label: list.mark() === SAME ? (isOpen ? "close" : "open") : "change",
            },
          ]),
      "approvals.host",
      "page.back",
    ],
    status: () => {
      const { approvals } = tools().get();
      return {
        left: [],
        right: approvals.length > 0 ? [quiet(`${approvals.length} always allowed`)] : [],
      };
    },
    body: (surface, view) => list.body(surface, view),
    foot: () => {
      const now = approval();
      if (now) return [quiet(`${now.tool}   x: ${now.agent} asks again the next time.`)];
      const place = placeOf();
      if (!place) return list.mark() === SAME ? [quiet("Enter opens or closes this part")] : [];
      return [{ text: MEANS[place.setting.value] ?? place.setting.about }];
    },
    get moves() {
      return {
        ...list.moves,
        copy: () => {
          const now = approval();
          if (now) app.copy(now.tool, "Name of the tool");
        },
      };
    },
  };
  const list = createList(app, {
    id: "approvals",
    items,
    empty: () => "",
    enter: () => {
      const place = placeOf();
      if (list.mark() === SAME) {
        isOpen = !isOpen;
        app.redraw();
      } else if (place) changeSetting(app, place.setting);
    },
  });
  return page;
}

export function openApprovals(app: App): void {
  const environmentId = app.target()?.ref.environmentId;
  const hosts = connectedHosts(app);
  const host = hosts.find((each) => each.environmentId === environmentId) ?? hosts[0];
  if (host) app.push(createApprovalsPage(app, host));
}
