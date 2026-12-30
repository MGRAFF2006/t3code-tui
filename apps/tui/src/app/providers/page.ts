/** The agents of the connected machines: what state they are in, and the step that is due. */
import type { ProviderInfo } from "../../client/areas/providers/types.ts";
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { providersOf } from "./known.ts";
import { type Agent, nextStep, STEP_WORDS, take } from "./steps.ts";

const SYMBOL: Readonly<Record<ProviderInfo["state"], Span | null>> = {
  ready: icon("done"),
  attention: icon("input"),
  broken: icon("failed"),
  off: null,
  quiet: icon("waiting"),
};

export interface ProvidersPage extends Page {
  readonly agent: () => Agent | null;
}

export function createProvidersPage(app: App): ProvidersPage {
  let state: ListState = LIST_START;
  let list: Arranged = { body: [], pinned: [] };
  let height = 10;

  const hosts = () => app.overview().hosts.filter(({ phase }) => phase === "connected");
  const agents = (): ReadonlyArray<Agent> =>
    hosts().flatMap((host) =>
      providersOf(app, host.environmentId)
        .get()
        .providers.map((info) => ({ host, info })),
    );
  const keyOf = ({ host, info }: Agent) => `${host.environmentId}:${info.id}`;
  const agent = () => agents().find((each) => keyOf(each) === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const enter = () => {
    const now = agent();
    if (now && !take(app, now)) app.table.run("app.menu");
  };

  const rowOf = (each: Agent): Item => {
    const { name, program, state: how, headline, version, updating, update } = each.info;
    return {
      kind: "row",
      key: keyOf(each),
      icon: updating === null ? SYMBOL[how] : icon("working"),
      title: name === program ? name : `${name}, ${program}`,
      tone: how === "off" ? "quiet" : how === "attention" || how === "broken" ? "loud" : "normal",
      columns: [
        update === null ? quiet(version ?? "") : inked(version ?? update.title, "woke"),
        updating === null ? { text: headline } : quiet(updating),
      ],
    };
  };
  const items = (): ReadonlyArray<Item> => {
    const several = hosts().length > 1;
    return hosts().flatMap((host): ReadonlyArray<Item> => {
      const { providers, loading, problem } = providersOf(app, host.environmentId).get();
      const words = problem ?? (loading ? "asking" : null);
      return [
        ...(several || words !== null
          ? [
              {
                kind: "heading" as const,
                text: words === null ? host.label : `${host.label}: ${words}`,
              },
            ]
          : []),
        ...providers.map((info) => rowOf({ host, info })),
      ];
    });
  };

  return {
    key: "providers",
    agent,
    title: () => {
      const [only, ...others] = hosts();
      return { text: "Providers", ...(only && others.length === 0 && { where: only.label }) };
    },
    places: () => ["providers", "read"],
    marked: () => (agent() ? ["provider"] : []),
    hints: (): ReadonlyArray<HintEntry> => {
      const now = agent();
      const step = now && nextStep(now.info);
      return [
        "page.step",
        { id: "page.enter", label: step ? STEP_WORDS[step] : "all actions" },
        ...(step ? ["app.menu"] : []),
        "page.back",
      ];
    },
    status: () => {
      const all = agents();
      const due = all.filter(({ info }) => info.enabled && nextStep(info) !== null).length;
      return {
        left: due > 0 ? [quiet(`${due} to look at`)] : [],
        right: all.length > 0 ? [quiet(count(all.length, "provider"))] : [],
      };
    },
    body: (surface, view) => {
      height = surface.height;
      list = arrange(items());
      state = reconcile(state, list, height);
      if (list.body.length === 0) {
        surface.text(3, 1, "No machine is connected.", QUIET, surface.width - 4);
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}, {}],
        focused: view.active,
        callingWords: () => "",
        onClick: (clicked) => {
          app.focusPage();
          const again = state.mark === clicked;
          set(markKey(state, list, height, clicked));
          if (again) enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const now = agent();
      if (!now) return [];
      const { info } = now;
      const { update } = info;
      const news = info.updateProblem ?? info.restart;
      if (news !== null) return [inked(news, "woke")];
      if (update !== null && info.enabled)
        return [{ text: [update.title, update.detail].filter(Boolean).join(", ") }];
      const words = info.detail ?? (info.account.signedIn ? null : info.account.line);
      if (words !== null) return [{ text: words }];
      return [quiet([info.email, info.models.join(", ")].filter(Boolean).join("   "))];
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
      copy: () => {
        const now = agent();
        if (now) app.copy(`${now.info.name} ${now.info.version ?? ""}`.trim(), "Name and version");
      },
    },
  };
}
