/** The models of an agent: favourites, those offered, and hidden ones. */
import type { AgentModel } from "../../client/areas/agent-settings/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { createFilter } from "../filter.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { confirmed } from "../confirm.ts";
import { agentKey, agentSettingsOf } from "./known.ts";
import type { Agent } from "./steps.ts";
import { hostPlace } from "../place-name.ts";

const ADD = "add";
const HIDDEN = "fold:hidden";

export interface ModelsPage extends Page {
  readonly model: () => AgentModel | null;
  /** Why nothing can be changed here. */
  readonly locked: () => string | null;
  /** Those the filter shows, that can be hidden or offered. */
  readonly turnable: (hidden: boolean) => ReadonlyArray<AgentModel>;
  readonly favorite: () => void;
  readonly hide: () => void;
  readonly hideAll: (hidden: boolean) => void;
  readonly move: (to: "up" | "down") => void;
  readonly remove: () => void;
  readonly add: () => void;
}

export function createModelsPage(app: App, agent: Agent): ModelsPage {
  const live = agentSettingsOf(app, agent);
  const filter = createFilter(app, "Name of the model");
  let isOpen = false;
  const found = () => live.get().models.filter(({ id, name }) => filter.fits(`${name} ${id}`));
  const model = () => live.get().models.find(({ id }) => id === list.mark()) ?? null;
  const rowOf = (each: AgentModel): Item => ({
    kind: "row",
    key: each.id,
    icon: null,
    title: each.name,
    tone: each.hidden ? "quiet" : "normal",
    columns: [
      quiet(each.favorite && each.hidden ? "hidden" : ""),
      quiet(each.own ? "added by you" : ""),
    ],
  });
  const items = (): ReadonlyArray<Item> => {
    const all = found();
    const favorites = all.filter(({ favorite }) => favorite);
    const offered = all.filter(({ favorite, hidden }) => !favorite && !hidden);
    const hidden = all.filter((each) => !each.favorite && each.hidden);
    const open = isOpen || filter.query() !== "";
    if (all.length === 0 && filter.query() !== "") return [];
    return [
      ...(favorites.length > 0
        ? [{ kind: "heading" as const, text: "Favourites" }, ...favorites.map(rowOf)]
        : []),
      ...(offered.length > 0
        ? [{ kind: "heading" as const, text: "Offered" }, ...offered.map(rowOf)]
        : []),
      ...(hidden.length > 0
        ? [
            filter.query() === ""
              ? { kind: "fold" as const, key: HIDDEN, label: `${hidden.length} hidden`, open }
              : { kind: "heading" as const, text: "Hidden" },
            ...(open ? hidden.map(rowOf) : []),
          ]
        : []),
      ...(filter.query() === "" && live.get().canAddModels
        ? [
            {
              kind: "row" as const,
              key: ADD,
              icon: null,
              title: "Add model",
              tone: "quiet" as const,
              columns: [],
              apart: hidden.length === 0,
            },
          ]
        : []),
    ];
  };
  const act = (
    { id, name }: AgentModel,
    work: Parameters<App["act"]>[0],
    undo: Parameters<App["act"]>[0],
    say: string,
    /** The bar goes along when the row changes its part. */
    then = id,
  ) => {
    list.show(then);
    void app.act(work, { undo, say: `${name} ${say}` });
  };

  const page: ModelsPage = {
    key: `models:${agentKey(agent)}`,
    model,
    locked: () => live.get().locked,
    turnable: (hidden) =>
      found().filter((each) => each.hidden !== hidden && !each.own && !(hidden && each.favorite)),
    favorite: () => {
      const now = model();
      if (!now) return;
      const { id, favorite } = now;
      act(
        now,
        () => live.setFavorite(id, !favorite),
        () => live.setFavorite(id, favorite),
        favorite ? "is no favourite any more." : "is a favourite.",
      );
    },
    hide: () => {
      const now = model();
      if (!now) return;
      const { id, hidden } = now;
      // Whoever hides one often hides the next one too.
      const shown = found().filter((each) => !each.hidden || each.id === id);
      const at = shown.findIndex((each) => each.id === id);
      const next = hidden ? undefined : (shown[at + 1] ?? shown[at - 1]);
      act(
        now,
        () => live.setHidden([id], !hidden),
        () => {
          list.show(id);
          return live.setHidden([id], hidden);
        },
        hidden ? "is offered again." : "is hidden.",
        next?.id,
      );
    },
    hideAll: (hidden) => {
      const ids = page.turnable(hidden).map(({ id }) => id);
      void app.act(() => live.setHidden(ids, hidden), {
        undo: () => live.setHidden(ids, !hidden),
        say: `${count(ids.length, "model")} ${hidden ? "hidden" : "offered"}.`,
      });
    },
    move: (to) => {
      const now = model();
      if (!now) return;
      const { id } = now;
      const beside = found().filter(
        (each) => each.favorite === now.favorite && (now.favorite || each.hidden === now.hidden),
      );
      if (beside.at(to === "up" ? 0 : -1)?.id === id) {
        app.fail("It cannot go further.");
        return;
      }
      act(
        now,
        () => live.moveModel(id, to),
        () => live.moveModel(id, to === "up" ? "down" : "up"),
        `moved ${to}.`,
      );
    },
    remove: () => {
      const now = model();
      if (!now) return;
      const { id, name } = now;
      confirmed(
        app,
        `Remove ${name} from ${live.get().name}?`,
        "New threads cannot use it then. It can be added again.",
        "Remove it",
        () => void app.act(() => live.removeModel(id), { say: `${name} is removed.` }),
      );
    },
    add: () =>
      app.open({
        kind: "ask",
        title: "Add model",
        about: `The id ${live.get().program} knows it by.`,
        placeholder: "claude-sonnet-5-5",
        enter: "next",
        run: (typed) => {
          const id = typed.trim();
          if (id === "") return "Something has to stand here.";
          app.open({
            kind: "ask",
            title: "Its name",
            about: "It may stay empty. Then the id is shown.",
            placeholder: id,
            enter: "add",
            run: (name) => {
              return app
                .enter(() => live.addModel({ id, name: name.trim() }), {
                  say: `${name.trim() || id} is added.`,
                  undo: () => live.removeModel(id),
                })
                .then((refused) => {
                  if (refused === null) list.show(id);
                  return refused;
                });
            },
          });
          return null;
        },
      }),
    title: () => ({
      text: `Models of ${live.get().name}`,
      where: hostPlace(app, agent.host),
      always: true,
    }),
    places: () => (filter.typing() ? ["models:write", "models", "write"] : ["models", "read"]),
    marked: () => (model() ? ["model"] : []),
    hints: (): ReadonlyArray<HintEntry> => {
      const now = model();
      const words = now
        ? now.favorite
          ? "no favourite"
          : "favourite"
        : list.mark() === ADD
          ? "add one"
          : "open or close";
      if (filter.typing()) return filter.hints(words);
      return [
        "page.step",
        { id: "page.enter", label: words },
        ...(now
          ? [
              ...(now.own
                ? ["model.remove"]
                : [{ id: "model.hide", label: now.hidden ? "offer" : "hide" }]),
              { id: "model.up", label: "order" },
            ]
          : []),
        "page.filter",
        "page.back",
      ];
    },
    status: () => {
      const all = live.get().models.length;
      return {
        left: filter.query() === "" ? [] : [quiet("Filter "), { text: filter.query() }],
        right: [quiet(filter.query() === "" ? count(all, "model") : `${found().length} of ${all}`)],
      };
    },
    body: (surface, view) => list.body(surface, view),
    foot: () => {
      const now = model();
      if (now) return [quiet(now.id)];
      return [
        quiet(
          list.mark() === ADD
            ? "One the agent knows and does not list, by its id"
            : "Enter opens or closes this part",
        ),
      ];
    },
    line: filter.line,
    get moves() {
      return {
        ...list.moves,
        ...filter.moves(),
        copy: () => {
          const now = model();
          if (now) app.copy(now.id, "The id");
        },
      };
    },
    back: filter.back,
  };
  const list = createList(app, {
    id: page.key,
    items,
    empty: () => (filter.query() === "" ? "It has no models yet." : "No model is called that."),
    atOnce: () => model() !== null,
    enter: () => {
      filter.settle();
      const { locked } = live.get();
      if (list.mark() === HIDDEN) isOpen = !isOpen;
      else if (locked !== null) app.fail(locked);
      else if (list.mark() === ADD) page.add();
      else page.favorite();
      app.redraw();
    },
  });
  return page;
}

export const openModels = (app: App, agent: Agent) => app.push(createModelsPage(app, agent));
