import { mayNot } from "../rights.ts";
import type { Conversation } from "../conversation/types.ts";
import type { Action, App } from "../types.ts";
import { isReading, readAloud, stopReading } from "./aloud.ts";
import { dictate, isWriting } from "./dictate.ts";
import { openVoiceSettings } from "./settings.ts";

const OPERATE = "orchestration:operate";
const conversationOf = (app: App) => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
/** The marked answer, or the last one. */
const answerOf = (app: App) => {
  const page = conversationOf(app);
  const item = page?.markedItem();
  const marked = item?.kind === "entry" ? item.entry : null;
  if (marked?.kind === "message" && marked.from !== "you") return marked;
  if (!page || page.places().includes("conversation:read")) return null;
  const last = page.desk.handle
    .get()
    .entries.findLast((entry) => entry.kind === "message" && entry.from === "agent");
  return last?.kind === "message" ? last : null;
};

export const voiceActions: ReadonlyArray<Action> = [
  {
    id: "voice.stop",
    name: "Stop reading aloud",
    keys: ["ctrl+c"],
    hint: "stop reading",
    when: isReading,
    run: stopReading,
  },
  {
    id: "voice.read",
    name: "Read aloud",
    terms: ["speak", "voice", "listen", "speech", "audio"],
    on: "message",
    when: (app) => {
      const page = conversationOf(app);
      const answer = answerOf(app);
      if (!page || answer === null) return false;
      if (answer.streaming) return "It is still being written.";
      return mayNot(app, page.desk.ref.environmentId, OPERATE) ?? true;
    },
    run: (app) => {
      const [page, answer] = [conversationOf(app), answerOf(app)];
      if (page && answer) readAloud(app, page.desk.ref.environmentId, answer.text);
    },
  },
  {
    id: "voice.dictate",
    name: (app) => (isWriting(app) ? "Stop writing down what I said" : "Dictate"),
    terms: ["voice", "speak", "microphone", "speech", "record", "talk"],
    when: (app) => {
      const target = app.page().dictation?.();
      if (!target) return "Open a thread or a new one first. What you say goes into its message.";
      return mayNot(app, target.environmentId, OPERATE) ?? true;
    },
    run: (app) => {
      const target = app.page().dictation?.();
      if (target) dictate(app, target);
    },
  },
  {
    id: "voice.settings",
    name: "Speech settings",
    terms: ["voice", "dictate", "read aloud", "language", "dictionary", "microphone", "key"],
    run: (app) => {
      const id = app.page().dictation?.()?.environmentId;
      openVoiceSettings(
        app,
        app.overview().hosts.find((host) => host.environmentId === id) ?? null,
      );
    },
  },
];
