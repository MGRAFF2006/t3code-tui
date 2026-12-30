/** The agents of the connected machines: what state they are in, and the step that is due. */
import type { ProviderInfo } from "../../client/areas/providers/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { createFilter } from "../filter.ts";
import { count } from "../format.ts";
import { createMachineList } from "../machine-list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { providersOf } from "./known.ts";
import { addAgent } from "./add.ts";
import { openAgentSettings } from "./agent-settings.ts";
import { createServiceRows, type Marked } from "./services.ts";
import { type Agent, nextStep, STEP_WORDS, take } from "./steps.ts";

const ADD = "add";

const SYMBOL: Readonly<Record<ProviderInfo["state"], Span | null>> = {
  ready: icon("done"),
  attention: icon("input"),
  broken: icon("failed"),
  off: null,
  quiet: icon("waiting"),
};

export interface ProvidersPage extends Page {
  readonly agent: () => Agent | null;
  readonly service: () => Marked | null;
}

/** `first` is the row to mark. */
export function createProvidersPage(app: App, first: string | null = null): ProvidersPage {
  const agents = (): ReadonlyArray<Agent> =>
    list.hosts().flatMap((host) =>
      providersOf(app, host.environmentId)
        .get()
        .providers.map((info) => ({ host, info })),
    );
  const keyOf = ({ host, info }: Agent) => `${host.environmentId}:${info.id}`;
  const agent = () => agents().find((each) => keyOf(each) === list.mark()) ?? null;
  const filter = createFilter(app, "An agent, a text generator or a usage source");
  const isLooking = () => filter.query() !== "";
  const services = createServiceRows(app, isLooking);
  const service = () => services.at(list.mark());
  const enter = () => {
    filter.settle();
    const now = agent();
    const other = services.enter(list.mark());
    if (other) {
      other.run();
      return;
    }
    if (list.mark() === ADD) addAgent(app);
    else if (now && !take(app, now)) openAgentSettings(app, now);
  };

  /** Somebody who never installed it does not miss it. */
  const isMissing = ({ state, version, canInstall, account }: ProviderInfo) =>
    canInstall || (state === "attention" && version === null && !account.canSignIn);
  const rowOf = (each: Agent): Item => {
    const { name, program, state: how, headline, version, updating, update } = each.info;
    return {
      kind: "row",
      key: keyOf(each),
      icon: updating !== null ? icon("working") : isMissing(each.info) ? null : SYMBOL[how],
      title: name === program ? name : `${name}, ${program}`,
      tone:
        how === "off" || isMissing(each.info)
          ? "quiet"
          : how === "attention" || how === "broken"
            ? "loud"
            : "normal",
      columns: [
        update === null ? quiet(version ?? "") : inked(version ?? update.title, "woke"),
        updating === null ? { text: headline } : quiet(updating),
      ],
    };
  };
  const list = createMachineList(app, {
    id: "providers",
    entries: (host) => {
      const { providers, loading, problem } = providersOf(app, host.environmentId).get();
      return {
        words: problem ?? (loading ? "asking" : null),
        items: providers.map((info) => rowOf({ host, info })),
      };
    },
    last: {
      kind: "row",
      key: ADD,
      icon: null,
      title: "Another agent or account",
      tone: "quiet",
      columns: [],
    },
    below: services.items,
    only: () =>
      isLooking()
        ? ({ title, note, columns }) =>
            filter.fits([title, note, ...columns.map(({ text }) => text)].join(" "))
        : null,
    atOnce: () => {
      const now = agent();
      return now !== null && nextStep(now.info) === "on";
    },
    enter: () => enter(),
  });

  if (first !== null) list.show(first);
  return {
    key: "providers",
    agent,
    service,
    title: () => ({ text: "Providers", ...list.where() }),
    places: () =>
      filter.typing() ? ["providers:write", "providers", "write"] : ["providers", "read"],
    line: filter.line,
    back: filter.back,
    marked: () => (agent() ? ["provider"] : service() ? ["service"] : []),
    hints: (): ReadonlyArray<HintEntry> => {
      const now = agent();
      const step = now && nextStep(now.info);
      const label =
        services.enter(list.mark())?.words ??
        (step ? STEP_WORDS[step] : list.mark() === ADD ? "add one" : "settings");
      if (filter.typing()) return filter.hints(label);
      return [
        "page.step",
        { id: "page.enter", label },
        ...(now ? ["app.menu"] : service() ? ["services.turn", "services.remove"] : []),
        "page.filter",
        "page.back",
      ];
    },
    status: () => {
      const all = agents();
      const due = all.filter(
        ({ info }) => info.enabled && !isMissing(info) && nextStep(info) !== null,
      ).length;
      const failed = services.failed();
      return {
        left: isLooking()
          ? [quiet("Filter "), { text: filter.query() }]
          : due + failed > 0
            ? [
                quiet(
                  [
                    ...(due > 0 ? [`${due} to look at`] : []),
                    ...(failed > 0 ? [`${failed} failed`] : []),
                  ].join(", "),
                ),
              ]
            : [],
        right: all.length > 0 ? [quiet(count(all.length, "provider"))] : [],
      };
    },
    body: list.body,
    foot: () => {
      const other = services.foot(list.mark());
      if (other) return other;
      const now = agent();
      if (!now)
        return list.mark() === ADD
          ? [quiet("One that is not here yet, or a second account of one that is")]
          : [];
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
    get moves() {
      return {
        ...list.moves,
        ...filter.moves(),
        copy: () => {
          const now = agent();
          const other = service();
          if (other) app.copy(other.one.address, "Address");
          if (now)
            app.copy(`${now.info.name} ${now.info.version ?? ""}`.trim(), "Name and version");
        },
      };
    },
  };
}
