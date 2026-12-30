/** "Copy prompt link" and "Open a prompt link". */
import type { PromptArea } from "../../client/areas/prompts/types.ts";
import { lineText } from "../../ui/blocks/line.ts";
import type { Conversation } from "../conversation/types.ts";
import { readBegun } from "../new-thread/kept.ts";
import type { Action, App } from "../types.ts";
import { isPromptLink, openPromptLink } from "./open.ts";

type About = Parameters<PromptArea["promptLink"]>[1];

const conversation = (app: App) => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};

/** The marked message, or else what stands in the box. */
function textHere(app: App): string {
  const page = conversation(app);
  if (page?.desk.where() === "read") {
    const item = page.markedItem();
    const entry = item?.kind === "entry" ? item.entry : null;
    return entry?.kind === "message" && entry.from === "you" ? entry.text : "";
  }
  if (page !== null) return page.desk.box.mode() === null ? page.desk.box.text() : "";
  const line = app.page().key === "new-thread" ? app.page().line?.() : undefined;
  return line ? lineText(line.state) : "";
}

function aboutHere(app: App): About {
  const page = conversation(app);
  if (page) {
    const row = page.desk.row();
    const { model } = page.desk.handle.get().settings;
    return row && { environmentId: row.ref.environmentId, projectId: row.projectId, model };
  }
  const [begun] = readBegun(app);
  return begun ? { ...begun, model: begun.model } : null;
}

async function copy(app: App, about: About): Promise<void> {
  const made = await app.busy("Making the link", app.client.promptLink(textHere(app), about));
  if (!made.ok) return app.fail(made.message);
  const isWithout = about !== null && !made.hasRepository;
  app.copy(made.link, "Prompt link", isWithout ? "only with the model: no remote here" : undefined);
}

export const promptLinkActions: ReadonlyArray<Action> = [
  {
    id: "prompt.copyLink",
    name: "Copy prompt link",
    terms: ["share", "url", "send", "text"],
    on: "message",
    when: (app) => textHere(app).trim() !== "",
    run: (app) => void copy(app, null),
  },
  {
    id: "prompt.copyLinkWithContext",
    name: "Copy prompt link with repository and model",
    terms: ["share", "url", "repo", "context"],
    on: "message",
    when: (app) => textHere(app).trim() !== "" && aboutHere(app) !== null,
    run: (app) => void copy(app, aboutHere(app)),
  },
  {
    id: "prompt.openLink",
    name: "Open a prompt link",
    terms: ["paste", "url", "new", "app.t3.codes"],
    run: (app) =>
      app.open({
        kind: "ask",
        title: "Open a prompt link",
        placeholder: "https://app.t3.codes/new?prompt=…",
        enter: "open",
        about: "Its text comes into the box. Nothing is sent before you press Enter there.",
        run: (text) => {
          if (!isPromptLink(text)) return "This is no prompt link of T3 Code.";
          void openPromptLink(app, text);
          return null;
        },
      }),
  },
];
