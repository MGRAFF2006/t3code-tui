/** "Use template": what a template that an agent has saved begins a message with. It is never sent by itself. */
import type { Action, App } from "../types.ts";
import type { SavedTemplate } from "../../client/entry-types.ts";
import { fromText } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import type { Conversation } from "./types.ts";

const conversation = (app: App) => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
function templatesHere(app: App): ReadonlyArray<SavedTemplate> {
  const page = conversation(app);
  const item = page?.desk.where() === "read" ? page.markedItem() : null;
  return item?.kind === "entry" && item.entry.kind === "message"
    ? (item.entry.templates ?? [])
    : [];
}

function use(app: App, { prompt }: SavedTemplate): void {
  const desk = conversation(app)?.desk;
  if (!desk) return;
  const { box } = desk;
  const before = box.text().trimEnd();
  desk.go("write");
  if (before.endsWith(prompt.trim())) return;
  const line = box.line();
  const end = line.document.text.length;
  // Behind everything, so that files and pieces that stand there already stay.
  box.change(
    insert(
      { ...line, caret: { at: end, anchor: end, rowEnd: false } },
      fromText(before === "" ? prompt : `\n\n${prompt}`),
    ),
  );
}

export const templateActions: ReadonlyArray<Action> = [
  {
    id: "message.useTemplate",
    name: "Use template",
    terms: ["document", "letter", "skill", "begin"],
    where: ["conversation:read"],
    on: "message",
    when: (app) => templatesHere(app).length > 0,
    run: (app) => {
      const templates = templatesHere(app);
      if (templates.length === 1) return use(app, templates[0]!);
      app.open({
        kind: "choose",
        title: "Use which template?",
        answers: templates.slice(0, 9).map((template, index) => ({
          key: String(index + 1),
          label: template.name,
          note: template.what,
          run: () => use(app, template),
        })),
      });
    },
  },
];
