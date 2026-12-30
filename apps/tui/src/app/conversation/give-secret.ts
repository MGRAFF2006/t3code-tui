/** A secret for the agent that nobody finds in the conversation: only its name and where it lies go into the message. */
import type { NewSecret } from "../../client/areas/agent-settings/types.ts";
import { fromText, join, ofPiece } from "../../ui/editor/document.ts";
import { edit } from "../../ui/editor/state.ts";
import { insert } from "../../ui/editor/paste.ts";
import { askSecret, secretsOf } from "../secrets/ask.ts";
import type { Action, App } from "../types.ts";
import type { PastedKey } from "./pasted-key.ts";
import type { Conversation, Desk } from "./types.ts";

const KEPT = "The agent can read it for a day, in a private file.";
const deskOf = (app: App): Desk | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation).desk : null;
};
const canStore = (desk: Desk) => {
  const { storesTyped, storesReferences } = secretsOf(desk.app, desk.ref.environmentId).get();
  return { storesTyped, storesReferences };
};

/** Puts it where the cursor is, or where the pasted key was. Comes back with why it was refused. */
async function store(
  desk: Desk,
  name: string,
  secret: NewSecret,
  instead: PastedKey | null,
): Promise<string | null> {
  const { app, handle, box } = desk;
  const stored = await app.busy("Keeping the secret", handle.storeSecret(name, secret));
  if (!stored.ok) return stored.message;
  const piece = ofPiece({
    id: `secret:${stored.text}`,
    kind: "secret",
    label: `[${name}, secret]`,
    text: stored.text,
  });
  const line = box.line();
  const at = instead === null ? -1 : line.document.text.indexOf(instead.text);
  if (instead !== null && at >= 0)
    box.change({
      ...edit(line, { start: at, end: at + instead.text.length }, piece),
      // The way back would bring the key into the box again.
      undo: null,
      redo: null,
    });
  else {
    const before = line.document.text.slice(0, line.caret.at);
    const gap = before === "" || /\s$/u.test(before) ? "" : " ";
    box.change(insert(line, join(fromText(gap), piece, fromText(" "))));
  }
  desk.go("write");
  app.say(KEPT);
  return null;
}

function askName(
  desk: Desk,
  start: string,
  next: (name: string) => void | Promise<string | null>,
): void {
  desk.app.open({
    kind: "ask",
    title: "Name of the secret",
    about: "The agent calls it by this name, like a variable.",
    text: start,
    placeholder: "TEAM_TOKEN",
    enter: "next",
    run: (typed) => {
      const name = typed.trim();
      if (!/^[A-Za-z_]\w{0,63}$/u.test(name))
        return "Letters, digits and _, not beginning with a digit.";
      return next(name) ?? null;
    },
  });
}

export const giveSecretActions: ReadonlyArray<Action> = [
  {
    id: "secret.keepPasted",
    name: "Keep the pasted key as a secret",
    terms: ["token", "password", "api key"],
    where: ["conversation"],
    first: true,
    when: (app) => {
      const desk = deskOf(app);
      return desk !== null && desk.pastedKey.found() !== null && canStore(desk).storesTyped;
    },
    run: (app) => {
      const desk = deskOf(app);
      const key = desk?.pastedKey.found();
      if (desk && key)
        askName(desk, key.name, (name) => store(desk, name, { value: key.value }, key));
    },
  },
  {
    id: "secret.give",
    name: "Give the agent a secret",
    terms: ["token", "password", "api key", "1password", "credential"],
    where: ["conversation"],
    when: (app) => {
      const desk = deskOf(app);
      if (!desk || desk.box.mode() !== null || desk.holdsBack()) return false;
      if (desk.away()) return "The machine is not there.";
      const { storesTyped, storesReferences } = canStore(desk);
      return storesTyped || storesReferences || "T3 on this machine is too old for that.";
    },
    run: (app) => {
      const desk = deskOf(app);
      if (!desk) return;
      askName(desk, "", (name) =>
        askSecret(app, {
          environmentId: desk.ref.environmentId,
          name,
          takesReference: canStore(desk).storesReferences,
          about: KEPT,
          take: (secret) => store(desk, name, secret, null),
        }),
      );
    },
  },
];
