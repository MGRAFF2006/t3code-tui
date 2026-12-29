/** The keys of the box. The conversation page brings its own actions here. */
import type { Action, App } from "../types.ts";
import type { Conversation } from "./types.ts";

const conversation = (app: App) => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
const working = (app: App) => app.page().ticking?.() === true;
const words = (app: App, enter: boolean) => {
  if (!working(app)) return enter ? "send" : "send";
  const queues = (app.settings().enterWhileWorking === "queue") === enter;
  return queues ? "queue" : "steer";
};

export const conversationActions: ReadonlyArray<Action> = [
  {
    id: "box.send",
    keys: ["enter"],
    where: ["conversation:write"],
    hint: (app) => words(app, true),
    help: "send",
    run: (app) => conversation(app)?.submit("enter"),
  },
  {
    id: "box.other",
    name: "Send the first queued message now",
    keys: ["ctrl+s"],
    where: ["conversation"],
    hint: (app) => words(app, false),
    help: "steer instead of queue, or the other way round",
    when: working,
    run: (app) => conversation(app)?.submit("other"),
  },
];
