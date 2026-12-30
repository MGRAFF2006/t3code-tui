/** What T3 gives to agents, on a machine or in one project: servers with tools, and skills. */
import type { ToolServer, ToolSkill } from "../../client/areas/tools/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, paragraph, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { confirmed } from "../confirm.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { openServerForm } from "./form.ts";
import { type Place, pickPlace, placeName, placesOf, toolsOf } from "./known.ts";
import { signInServer } from "./sign-in.ts";
import { hostPlace } from "../place-name.ts";

const ADD = "add";
const SKILLS = "fold:skills";
const WORDS: Readonly<Record<ToolServer["state"], string>> = {
  ready: "Ready",
  untried: "On",
  off: "Off",
  "needs sign-in": "Not signed in",
  failed: "Failed",
  checking: "Checking",
};
const SYMBOL: Readonly<Record<ToolServer["state"], Span | null>> = {
  ready: icon("done"),
  untried: null,
  off: null,
  "needs sign-in": icon("input"),
  failed: icon("failed"),
  checking: icon("waiting"),
};

export interface ToolsPage extends Page {
  readonly server: () => ToolServer | null;
  readonly skill: () => ToolSkill | null;
  readonly toolsOf: () => Place;
  /** Why the marked one cannot be changed. */
  readonly locked: () => string | null;
  readonly turn: () => void;
  /** Removes a server, or lets the project do as the machine does. */
  readonly takeAway: () => void;
  readonly signOut: () => void;
  readonly refresh: () => void;
  readonly switchPlace: () => void;
  readonly toMachine: () => void;
}

/** The place of the thread somebody looks at comes first to mind, but its machine is where most servers are. */
const firstPlace = (app: App): Place | null => {
  const environmentId = app.target()?.ref.environmentId;
  const all = placesOf(app);
  return all.find(({ host }) => host.environmentId === environmentId) ?? all[0] ?? null;
};

export function createToolsPage(app: App, start: Place, first: string | null = null): ToolsPage {
  let place = start;
  let isOpen = false;
  const tools = () => toolsOf(app, place);
  const state = () => tools().get();
  const hostName = () => place.host.label;
  const serverKey = ({ id }: ToolServer) => `server:${id}`;
  const skillKey = ({ name }: ToolSkill) => `skill:${name}`;
  const server = () => state().servers.find((one) => serverKey(one) === list.mark()) ?? null;
  const skill = () => state().skills.find((one) => skillKey(one) === list.mark()) ?? null;

  const wordsOf = (words: string, switchedHere: boolean): Span =>
    switchedHere ? { text: `${words}, only here`, style: { bold: true } } : { text: words };
  const serverRow = (one: ToolServer): Item => ({
    kind: "row",
    key: serverKey(one),
    icon: SYMBOL[one.on ? one.state : "off"],
    title: one.name,
    tone: !one.on
      ? "quiet"
      : one.state === "needs sign-in" || one.state === "failed"
        ? "loud"
        : "normal",
    columns: [
      quiet(one.from === "agent" ? one.agents.join(", ") : ""),
      wordsOf(WORDS[one.on ? one.state : "off"], one.switchedHere),
    ],
  });
  const skillRow = (one: ToolSkill): Item => ({
    kind: "row",
    key: skillKey(one),
    icon: one.on ? icon("done") : null,
    title: one.name,
    tone: one.on ? "normal" : "quiet",
    columns: [quiet(""), wordsOf(one.on ? "On" : "Off", one.switchedHere)],
  });
  const part = (text: string, from: ToolServer["from"], adds: boolean): ReadonlyArray<Item> => {
    const rows = state().servers.filter((one) => one.from === from);
    if (rows.length === 0 && !adds) return [];
    return [
      { kind: "heading", text },
      ...rows.map(serverRow),
      ...(adds
        ? [
            {
              kind: "row" as const,
              key: ADD,
              icon: null,
              title: "Add server",
              tone: "quiet" as const,
              columns: [],
            },
          ]
        : []),
    ];
  };
  const items = (): ReadonlyArray<Item> => {
    const { loading, problem, skills } = state();
    if (problem !== null || loading)
      return [{ kind: "heading", text: problem ?? `Asking ${hostName()}` }];
    const off = skills.filter(({ on }) => !on).length;
    const here = skills.filter(({ switchedHere }) => switchedHere).length;
    const label = [
      count(skills.length, "skill"),
      ...(off > 0 ? [`${off} off`] : []),
      ...(here > 0 ? [`${here} of them only here`] : []),
    ].join(", ");
    return [
      ...(place.project
        ? [
            ...part(`Only agents in ${place.project.title} get`, "project", true),
            ...part(`Every agent on ${hostName()} gets`, "machine", false),
          ]
        : part("Every agent here gets", "machine", true)),
      ...part("Agents have by themselves", "agent", false),
      ...(skills.length > 0
        ? [
            { kind: "fold" as const, key: SKILLS, label, open: isOpen },
            ...(isOpen ? skills.map(skillRow) : []),
          ]
        : []),
    ];
  };

  const show = (title: string, lines: ReadonlyArray<string>) =>
    app.open({
      kind: "text",
      title,
      status: "",
      lines: (width) => lines.flatMap((line) => paragraph(line, width)),
      foot: () => "",
    });
  const openForm = (of: ToolServer | null) =>
    openServerForm(app, place, tools(), of, (name) => {
      const from = place.project ? "project" : "machine";
      const made = state().servers.find((one) => one.name === name && one.from === from);
      if (made) list.show(serverKey(made));
    });
  const enter = () => {
    const mark = list.mark();
    const { serversLocked } = state();
    const now = server();
    const known = skill();
    if (mark === SKILLS) {
      isOpen = !isOpen;
      app.redraw();
    } else if (known)
      show(known.name, [
        known.description ?? "It has no description.",
        "",
        known.agents.length === 0
          ? "No agent can load it."
          : `${known.agents.join(", ")} can load it.`,
      ]);
    else if (mark === ADD || now)
      if (
        serversLocked !== null &&
        (mark === ADD || now?.can.edit || now?.can.signIn || now?.can.share)
      )
        app.fail(serversLocked);
      else if (!now) openForm(null);
      else if (now.can.signIn && now.state === "needs sign-in")
        signInServer(app, place, tools(), now);
      else if (now.can.edit || now.can.share) openForm(now);
      else
        show(
          now.name,
          [now.where, now.note ?? ""].filter((line) => line !== ""),
        );
  };
  const enterWords = () => {
    const now = server();
    if (list.mark() === SKILLS) return isOpen ? "close" : "open";
    if (list.mark() === ADD) return "add one";
    if (!now) return "show";
    if (now.can.signIn && now.state === "needs sign-in") return "sign in";
    return now.can.edit ? "change" : now.can.share ? "give to all" : "show";
  };
  const go = (next: Place) => {
    place = next;
    list.anew();
    app.redraw();
  };

  const page: ToolsPage = {
    key: "tools",
    server,
    skill,
    toolsOf: () => place,
    locked: () => (server() ? (state().locked ?? null) : state().locked),
    turn: () => {
      const live = tools();
      const now = server();
      const known = skill();
      const one = now ?? known;
      if (!one) return;
      const set = (on: boolean) =>
        now ? live.turnServer(now.id, on) : live.turnSkill(one.name, on);
      const where = place.project ? ` in ${place.project.title}` : "";
      void app.act(() => set(!one.on), {
        undo: () =>
          // What the machine said before is not the same as saying it here.
          place.project && !one.switchedHere && now?.from !== "project"
            ? live.followMachine(now ? "server" : "skill", one.name)
            : set(one.on),
        say: `${one.name} is ${one.on ? "off" : "on"}${where}.`,
      });
    },
    takeAway: () => {
      const live = tools();
      const now = server();
      const one = now ?? skill();
      if (!one) return;
      if (one.switchedHere) {
        const kind = now ? "server" : "skill";
        void app.act(() => live.followMachine(kind, one.name), {
          undo: () => (now ? live.turnServer(now.id, one.on) : live.turnSkill(one.name, one.on)),
          say: `${one.name} is as ${hostName()} has it.`,
        });
      } else if (now)
        confirmed(
          app,
          `Remove ${now.name} from ${placeName(place)}?`,
          "Its sign-in and the keys T3 keeps for it go too. Agents lose its tools in their next session.",
          "Remove it",
          () =>
            void app.act(() => live.remove(now.id), {
              say: `${now.name} is removed.`,
              busy: `Removing ${now.name}`,
            }),
        );
    },
    signOut: () => {
      const now = server();
      if (now)
        void app.act(() => tools().signOut(now.id), {
          say: `Signed out of ${now.name}.`,
          busy: `Signing out of ${now.name}`,
        });
    },
    refresh: () => {
      tools().refresh();
      app.say("Looking at them again.");
    },
    switchPlace: () => pickPlace(app, place, "Tools of", go),
    toMachine: () => {
      const now = server();
      go({ host: place.host, project: null });
      if (now) list.show(serverKey(now));
    },
    title: () => ({
      text: "Tools",
      where: hostPlace(
        app,
        place.host,
        place.project ? `${place.project.title} on ${hostName()}` : hostName(),
      ),
      always: true,
    }),
    places: () => ["tools", "read"],
    marked: () => [
      ...(server() ? ["tool-server"] : []),
      ...(skill() ? ["tool-skill"] : []),
      "tools",
    ],
    hints: (): ReadonlyArray<HintEntry> => {
      const one = server() ?? skill();
      return [
        "page.step",
        { id: "page.enter", label: enterWords() },
        ...(one
          ? [
              { id: "tools.turn", label: one.on ? "off" : "on" },
              ...(one.switchedHere
                ? [{ id: "tools.remove", label: `as ${hostName()}` }]
                : server()?.can.remove
                  ? ["tools.remove"]
                  : []),
            ]
          : []),
        "tools.place",
        "page.back",
      ];
    },
    status: () => {
      const { servers } = state();
      const on = servers.filter((one) => one.on);
      const [waiting, failed] = [
        on.filter((one) => one.state === "needs sign-in").length,
        on.filter((one) => one.state === "failed").length,
      ];
      const due = [
        ...(waiting > 0 ? [`${waiting} not signed in`] : []),
        ...(failed > 0 ? [`${failed} failed`] : []),
      ];
      return {
        left: due.length > 0 ? [quiet(due.join(", "))] : [],
        right: servers.length > 0 ? [quiet(count(servers.length, "server"))] : [],
      };
    },
    body: (surface, view) => list.body(surface, view),
    foot: () => {
      const now = server();
      const known = skill();
      if (list.mark() === ADD) return [quiet("A command on that machine, or an address")];
      if (known)
        return [
          { text: known.description ?? "It has no description." },
          quiet(`   ${known.agents.join(", ")}`),
        ];
      if (!now) return [quiet("What agents can load when a task needs it")];
      const note = now.switchedHere
        ? `${hostName()} has it ${now.onMachine ? "on" : "off"}.`
        : !now.on && now.from === "agent"
          ? `It stays in ${now.agents.join(" and ")}, only threads of T3 do without it.`
          : now.note;
      const isBad = now.on && now.state === "failed";
      return [
        ...(now.where === "" ? [] : [quiet(`${now.where}   `)]),
        ...(note === null ? [] : [isBad ? inked(note, "woke") : { text: note }]),
      ];
    },
    get moves() {
      return {
        ...list.moves,
        copy: () => {
          const now = server();
          if (now) app.copy(now.where, now.kind === "command" ? "Command" : "Address");
        },
      };
    },
  };
  const list = createList(app, {
    id: "tools",
    items,
    empty: () => "No agent here has servers or skills.",
    enter,
  });
  if (first !== null) list.show(first);
  return page;
}

export function openTools(app: App): void {
  const place = firstPlace(app);
  if (place) app.push(createToolsPage(app, place));
}
