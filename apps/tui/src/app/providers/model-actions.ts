/** What can be done with a model of an agent. */
import type { Action, App } from "../types.ts";
import type { AgentModel } from "../../client/areas/agent-settings/types.ts";
import type { ModelsPage } from "./models-page.ts";

const WHERE = ["models"];
const pageOf = (app: App): ModelsPage | null => {
  const page = app.page();
  return page.places().includes("models") ? (page as ModelsPage) : null;
};
const run = (work: (page: ModelsPage) => void) => (app: App) => {
  const page = pageOf(app);
  if (page) work(page);
};
/** The reason of the machine comes before that of the model. */
const possible =
  (own: (model: AgentModel) => boolean | string) =>
  (app: App): boolean | string => {
    const page = pageOf(app);
    const model = page?.model();
    return page && model ? (page.locked() ?? own(model)) : false;
  };
const all = (hidden: boolean): Action => {
  const amount = (app: App) => pageOf(app)?.turnable(hidden).length ?? 0;
  return {
    id: hidden ? "model.hideAll" : "model.offerAll",
    name: (app) => `${hidden ? "Hide" : "Offer"} all ${amount(app)} shown`,
    on: "model",
    where: WHERE,
    when: (app) => amount(app) > 1 && (pageOf(app)?.locked() ?? true),
    run: run((page) => page.hideAll(hidden)),
  };
};

export const modelActions: ReadonlyArray<Action> = [
  {
    id: "model.hide",
    name: (app) => (pageOf(app)?.model()?.hidden === true ? "Offer it again" : "Hide it"),
    keys: ["v"],
    where: WHERE,
    on: "model",
    hint: "hide",
    help: "hide or offer a model",
    when: possible(({ own }) => !own || "One of your own is always offered. x removes it."),
    run: run((page) => page.hide()),
  },
  {
    id: "model.up",
    name: "Move up",
    keys: ["shift+up"],
    shown: "Shift+↑",
    helpKeys: "Shift+↑↓",
    where: WHERE,
    on: "model",
    hint: "order",
    help: "change the order",
    when: possible(() => true),
    run: run((page) => page.move("up")),
  },
  {
    id: "model.down",
    name: "Move down",
    keys: ["shift+down"],
    where: WHERE,
    on: "model",
    when: possible(() => true),
    run: run((page) => page.move("down")),
  },
  all(true),
  all(false),
  {
    id: "model.remove",
    name: "Remove it",
    keys: ["x"],
    where: WHERE,
    on: "model",
    hint: "remove",
    help: "remove a model you added",
    danger: true,
    when: possible(({ own }) => own || "It comes with the agent. v hides it."),
    run: run((page) => page.remove()),
  },
];
