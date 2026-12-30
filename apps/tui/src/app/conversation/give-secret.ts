/** A secret for the agent that nobody finds in the conversation: only its name and where it lies go into the message. */
import { whenBack } from "./came-late.ts";
import type { NewSecret } from "../../client/areas/agent-settings/types.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import { PIECE } from "../../ui/editor/cells.ts";
import { type Document, fromText, join, ofPiece } from "../../ui/editor/document.ts";
import { edit } from "../../ui/editor/state.ts";
import { insert } from "../../ui/editor/paste.ts";
import { askSecret, secretsOf } from "../secrets/ask.ts";
import type { Action } from "../types.ts";
import type { PastedKey } from "./pasted-key.ts";
import { deskOf, type Desk } from "./types.ts";

const PIECES = new RegExp(PIECE, "gu");
const KEPT = "The agent can read it for a day, in a private file.";
/** Anything shorter also stands in ordinary words. */
const WORTH_LOOKING = 8;
const canStore = (desk: Desk) => {
  const { storesTyped, storesReferences } = secretsOf(desk.app, desk.ref.environmentId).get();
  return { storesTyped, storesReferences };
};

/** Everywhere it stands, also inside of a long paste that is folded into one piece. */
export function withoutKey(line: LineState, key: string, piece: Document): LineState {
  let next = line;
  for (;;) {
    const { text, pieces } = next.document;
    const at = text.indexOf(key);
    if (at >= 0) {
      next = edit(next, { start: at, end: at + key.length }, piece);
      continue;
    }
    const index = pieces.findIndex((each) => each.kind === "text" && each.text.includes(key));
    if (index < 0) break;
    const start = [...text.matchAll(PIECES)][index]!.index;
    next = edit(next, { start, end: start + 1 }, { text: pieces[index]!.text, pieces: [] });
  }
  // The way back would bring the key into the box again.
  return { ...next, undo: null, redo: null, copied: null };
}

/** Puts it where the cursor is, or where the pasted key was. Comes back with why it was refused. */
async function store(
  desk: Desk,
  name: string,
  secret: NewSecret,
  instead: PastedKey | null,
): Promise<string | null> {
  const { app, handle, box } = desk;
  const { isHere, isSameBox } = whenBack(desk);
  const stored = await app.busy("Keeping the secret", handle.storeSecret(name, secret));
  if (!stored.ok) return stored.message;
  if (!isSameBox()) {
    app.fail(`${name} is kept, but you went on, so the message does not have it. Give it again.`);
    return null;
  }
  const value = "value" in secret ? secret.value : null;
  const piece = ofPiece({
    id: `secret:${stored.text}`,
    kind: "secret",
    label: `[${name}, secret]`,
    text: stored.text,
  });
  if (instead === null) {
    const line = box.line();
    const before = line.document.text.slice(0, line.caret.at);
    const gap = before === "" || /\s$/u.test(before) ? "" : " ";
    box.change(insert(line, join(fromText(gap), piece, fromText(" "))));
  } else if (box.mode()?.kind !== "find") {
    // It can stand there once more under another name.
    const rest = withoutKey(box.line(), instead.text, piece);
    box.change(withoutKey(rest, instead.value, piece));
  }
  if (isHere()) desk.go("write");
  // Whoever has read that it is kept sends the message, so the text that would go out decides.
  if (value !== null && value.length >= WORTH_LOOKING && box.text().includes(value)) {
    const inside = box.line().document.pieces.find(({ text }) => text.includes(value));
    app.fail(
      `It is kept, but the message still has it${inside ? ` in ${inside.label}` : ""}. Take it out before you send.`,
    );
  } else app.say(KEPT);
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
    run: async (typed) => {
      const name = typed.trim();
      if (!/^[A-Za-z_]\w{0,63}$/u.test(name))
        return "Letters, digits and _, not beginning with a digit.";
      // The name goes into the message.
      if (await desk.pastedKey.isKey(name))
        return "This looks like the key itself. Give it a name.";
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
