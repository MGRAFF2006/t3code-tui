/** The keys of the box and of the marked thing. */
import type { Action, App } from "../types.ts";
import { boxActions } from "./box-more.ts";
import { promptLinkActions } from "../prompt-links/actions.ts";
import { freshActions } from "./fresh.ts";
import { giveSecretActions } from "./give-secret.ts";
import { moreActions } from "./more.ts";
import { shareActions } from "./share.ts";
import { stashActions } from "./stash.ts";
import { templateActions } from "./templates.ts";
import type { Conversation } from "./types.ts";

const conversation = (app: App) => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
const READ = ["conversation:read"];

export const conversationActions: ReadonlyArray<Action> = [
  {
    id: "box.send",
    keys: ["enter"],
    where: ["conversation:write"],
    hint: (app) => conversation(app)?.submitWords("enter") ?? "send",
    help: "send",
    run: (app) => conversation(app)?.submit("enter"),
  },
  {
    id: "box.other",
    name: (app) => {
      const page = conversation(app);
      // With its key gone this is the only way to it.
      if (!page || app.settings().enterInBox === "send") return "";
      const words = page.submitWords("other");
      return words === ""
        ? ""
        : `${words[0]!.toUpperCase()}${words.slice(1)} the message in the box`;
    },
    keys: ["ctrl+s"],
    where: ["conversation"],
    hint: (app) => conversation(app)?.submitWords("other") ?? "steer",
    help: "steer, or queue instead",
    when: (app) => conversation(app)?.canSubmitOther() === true,
    run: (app) => conversation(app)?.submit("other"),
  },
  {
    // It has no key: Ctrl+S in an empty box brings back what was put aside, and on the message it is Enter.
    id: "queue.sendFirst",
    name: "Send the first queued message now",
    terms: ["steer", "queue", "next"],
    where: ["conversation"],
    when: (app) => conversation(app)?.sendQueued() != null,
    run: (app) => conversation(app)?.sendQueued()?.(),
  },
  {
    id: "box.image",
    name: "Paste an image",
    terms: ["attach", "picture", "clipboard", "screenshot"],
    keys: ["ctrl+v"],
    where: ["conversation"],
    help: "paste an image",
    when: (app) => conversation(app) !== null,
    run: (app) => conversation(app)?.pasteImage(),
  },
  {
    id: "box.editor",
    name: "Write in your editor",
    terms: ["$EDITOR", "vim", "nano", "helix"],
    where: ["conversation"],
    when: (app) => conversation(app)?.editOutside != null,
    run: (app) => conversation(app)?.editOutside?.(),
  },
  {
    id: "message.edit",
    name: (app) => conversation(app)?.acts().edit?.name ?? "",
    keys: ["e"],
    where: READ,
    on: "message",
    hint: (app) => conversation(app)?.acts().edit?.words ?? "edit",
    help: "edit your message from here",
    when: (app) => {
      const edit = conversation(app)?.acts().edit;
      return edit ? (edit.blocked ?? true) : false;
    },
    run: (app) => conversation(app)?.acts().edit?.run(),
  },
  {
    id: "message.remove",
    name: (app) => conversation(app)?.acts().remove?.name ?? "",
    keys: ["x"],
    where: READ,
    on: "message",
    hint: (app) => conversation(app)?.acts().remove?.words ?? "remove",
    help: "remove a queued message",
    when: (app) => {
      const remove = conversation(app)?.acts().remove;
      return remove ? (remove.blocked ?? true) : false;
    },
    run: (app) => conversation(app)?.acts().remove?.run(),
  },
  {
    id: "turn.openAll",
    name: (app) =>
      conversation(app)?.openAll.isOpen() ? "Close all tool calls" : "Open all tool calls",
    terms: ["expand", "collapse", "work"],
    keys: ["a"],
    where: READ,
    hint: (app) => (conversation(app)?.openAll.isOpen() ? "close all" : "open all"),
    help: "open or close all calls",
    when: (app) => conversation(app) !== null,
    run: (app) => conversation(app)?.openAll.run(),
  },
  {
    id: "thread.browser",
    name: "Open thread in the browser",
    terms: ["web", "link", "url"],
    keys: ["b"],
    where: READ,
    hint: "browser",
    help: "open in the browser",
    when: (app) => conversation(app) !== null,
    run: (app) => conversation(app)?.openInBrowser(),
  },
  ...stashActions,
  ...freshActions,
  ...templateActions,
  ...promptLinkActions,
  ...shareActions,
  ...boxActions,
  ...giveSecretActions,
  ...moreActions,
];
