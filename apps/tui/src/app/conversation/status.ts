/** The words around the conversation: the rule above the box, its hint, and the keys. */
import { bold, inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { measure } from "../../ui/text/cells.ts";
import type { Span } from "../../ui/types.ts";
import { age, clockTime, count, running } from "../format.ts";
import { choiceFor, optionWords, PERMISSIONS } from "../options/groups.ts";
import type { HintEntry, Page, Status } from "../types.ts";
import { goalWords } from "./goal.ts";
import type { Entry } from "../../client/types.ts";
import { shareWords } from "./share.ts";
import { beginsAnew } from "./fresh.ts";
import { goneFrom, moveWords, readsOnly } from "./moved.ts";
import { canAskToGoOn } from "./running.ts";
import type { Sending } from "./sending.ts";
import { secretsOf } from "../secrets/ask.ts";
import { placeOf } from "../place-name.ts";
import type { Desk, MarkedActs } from "./types.ts";
import { fileWords } from "./pasted-files.ts";

const widthOf = (spans: ReadonlyArray<Span>) =>
  spans.reduce((sum, { text }) => sum + measure(text), 0);
const isUnfinished = (entry: Entry) => "endedAt" in entry && entry.endedAt === null;
const BACK_MS = 4_000;
const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";
export const TAB_WRITES = "Tab to write";

export interface Around {
  readonly width: number;
  /** When the machine came back. */
  readonly backAt: number | null;
  /** Lines above the screen that no other place mentions. */
  readonly above: number;
}

export function statusOf(desk: Desk, sending: Sending, { width, backAt, above }: Around): Status {
  const { app, handle, box, requests, find } = desk;
  const thread = handle.get();
  const now = app.clock.now();
  if (box.mode()?.kind === "find") {
    const words = find.words();
    return { left: [bold("Find"), quiet(words === "" ? "" : `  ${words}`)], right: [] };
  }
  const { model, modelLabel, runtimeMode, interactionMode } = thread.settings;
  const settings = (): ReadonlyArray<Span> => {
    if (above > 0) return [quiet(`↑ ${count(above, "line")}`)];
    // In a narrow terminal what waits is worth more than the name of the model.
    if (width <= (requests.current() ? 70 : 50) || modelLabel === "") return [];
    const choice = width > 70 ? choiceFor(handle.models.get(), model) : null;
    const words =
      width > 70
        ? [
            modelLabel,
            choice ? optionWords(choice, model) : "",
            PERMISSIONS[runtimeMode],
            interactionMode === "plan" ? "Plan" : "",
          ]
        : [modelLabel];
    return [quiet(words.filter(Boolean).join(", "))];
  };

  const meaning = desk.where() === "write" ? sending.meaning(width) : null;
  if (desk.where() === "write" && desk.pastedKey.found() !== null) {
    const words = keyWords(desk);
    // What Enter does with a request or an earlier message comes first.
    if (meaning !== null && (requests.current() !== null || box.mode() !== null))
      return { left: [inked(meaning, "needs")], right: [inked("Looks like a key", "woke")] };
    return { left: [inked(words, "woke")], right: [] };
  }
  if (meaning !== null)
    return {
      left: [box.mode() === null ? inked(meaning, "needs") : bold(meaning)],
      right: [],
    };
  const files = desk.where() === "write" ? fileWords(desk, width) : null;
  if (files !== null) return { left: [{ text: files }], right: [] };

  const machine = desk.host();
  if (machine && machine.phase !== "connected") {
    const words =
      machine.phase === "blocked"
        ? (machine.problem ?? `${machine.label} refuses this client`)
        : machine.phase === "connecting"
          ? `Connecting to ${machine.label}`
          : machine.phase === "offline"
            ? `${machine.label} is offline`
            : `Reconnecting to ${machine.label}${machine.retryAt !== null && machine.retryAt > now ? `, next try in ${running(now, machine.retryAt)}` : ""}`;
    const lost = machine.lastContact;
    return {
      left: [icon("offline", { ink: "woke" }), inked(` ${words}`, "woke")],
      right: lost !== null && width > 70 ? [quiet(`last contact ${clockTime(lost)}`)] : settings(),
    };
  }
  const left = (): ReadonlyArray<Span> => {
    const failed = box.failedUploads();
    if (failed !== null) return [inked(failed.why, "woke")];
    const moves = moveWords(thread.handOff);
    if (moves !== null)
      return [inked(moves, thread.handOff?.state === "failed" ? "failed" : "woke")];
    if (thread.problem) return [inked(thread.problem, "woke")];
    if (backAt !== null && now - backAt < BACK_MS) return [inked("Back", "done")];
    const asks = requests.current();
    if (asks?.kind === "secret" && desk.where() === "request") {
      const { at, of } = requests.steps();
      const { label, secret, optional } = asks.fields[at]!;
      const words = [of > 1 ? label : "", secret ? "hidden" : "", optional ? "optional" : ""];
      const said = words.filter(Boolean).join(", ");
      return [inked(said.slice(0, 1).toUpperCase() + said.slice(1), "needs")];
    }
    if (requests.current()?.kind === "plan") return [inked("Waiting for you", "needs")];
    if (requests.current()) return [inked(`Waiting for you, ${age(desk.askedAt(), now)}`, "needs")];
    const queued = thread.entries.filter((entry) => entry.kind === "queued").length;
    if (thread.queuePaused && queued > 0 && !thread.running)
      return [
        inked(
          `Paused. ${count(queued, "queued message")} ${queued === 1 ? "waits" : "wait"}`,
          "woke",
        ),
      ];
    if (thread.setup?.state === "running")
      return [
        icon("working"),
        inked(` Setting up ${running(thread.setup.startedAt, now)}`, "working"),
      ];
    if (!thread.running && thread.parent?.readOnly && thread.entries.some(isUnfinished))
      return [icon("working"), inked(" Working", "working")];
    if (thread.running) {
      const since = thread.runningSince;
      return [
        icon("working"),
        inked(` Working${since === null ? "" : ` ${running(since, now)}`}`, "working"),
      ];
    }
    const agents = thread.entries.findLast((entry) => entry.kind === "fold")?.agents?.active ?? 0;
    return agents > 0 ? [icon("waiting"), quiet(` Waiting for ${count(agents, "subagent")}`)] : [];
  };
  const says = left();
  const right = settings();
  const room = width - 8 - widthOf(says) - widthOf(right);
  const shared = shareWords(thread.share, now);
  const goal =
    shared !== null && shared.length <= room ? [quiet(shared)] : goalWords(thread.goal, room);
  return {
    left: [...says, ...(says.length > 0 && goal.length > 0 ? [{ text: "  " }] : []), ...goal],
    right,
  };
}

/** `where`: the keys can be in the list beside it, and then nothing invites to write. */
export function placeholderOf(desk: Desk, where = desk.where()): string {
  const { handle, box, requests } = desk;
  const mode = box.mode();
  if (mode?.kind === "find") return "Words in this thread";
  if (mode !== null) return "";
  const request = requests.current();
  const machine = desk.host();
  const gone = goneFrom(desk);
  if (gone !== null) return gone.advice;
  if (handle.get().parent?.readOnly) return "Write to the parent thread, Esc goes there";
  if (machine && desk.away())
    return `Keep writing. Messages are sent when ${machine.label} is back.`;
  if (request?.kind === "secret" && where !== "request") return "Tab enters the secret";
  const child = desk.askedBy();
  // While reading, Tab leads to what waits, and from there to the box.
  if (request && where === "read" && readsOnly(desk) === null)
    return child === null ? "Tab to answer" : `Tab to answer “${child.label}”`;
  if (request && child !== null && !requests.takesWords())
    return where === "write"
      ? `Write to this thread. Tab answers “${child.label}”`
      : "Tab to write to this thread";
  if (request?.kind === "guest")
    return where === "write"
      ? `Write to the agent. Tab answers “${request.name}”`
      : "Tab to write to the agent";
  if (request?.kind === "approval")
    return where === "write"
      ? "Say what to do instead. Enter declines and sends it"
      : "Tab to decline and say what to do instead";
  if (request?.kind === "plan")
    return where === "write" ? "Say what to change in the plan" : "Tab to say what to change";
  if (request && requests.takesWords())
    return where === "write" ? "Type your answer" : "Tab to type your answer";
  if (request && where !== "write") return "Tab to write to the agent instead";
  if (request?.kind === "question" && !request.dismissible && child === null)
    return "Tab leads to the answers. ^S sends a message";
  if (where !== "write") return TAB_WRITES;
  const { queuePaused, entries } = handle.get();
  if (queuePaused && entries.some((entry) => entry.kind === "queued"))
    return "A new message starts the queue again too";
  if (beginsAnew(desk)) return "The next message begins anew, the agent forgets what was said";
  return suggested(desk) ?? PLACEHOLDER;
}

/** What the agent expects to be asked next. It stands in the empty box, and → takes it. */
export const suggested = (desk: Desk): string | null => {
  const { handle, box, requests } = desk;
  const isFree = box.mode() === null && box.isEmpty() && requests.current() === null;
  // It would speak of what the agent is about to forget.
  return isFree && !beginsAnew(desk) && !handle.get().running ? handle.get().suggestedPrompt : null;
};

/** Promises only what the machine can do. */
const keyWords = ({ app, ref }: Desk) =>
  secretsOf(app, ref.environmentId).get().storesTyped
    ? "This looks like a key. ^K keeps it as a secret"
    : "This looks like a key, and Enter sends it as text";

/** What Enter needs in an empty box: a letter answers an approval from here too, without the way over Tab. */
function answersFor({ box, requests, away }: Desk): ReadonlyArray<HintEntry> {
  if (requests.current()?.kind !== "approval" || !box.isEmpty() || away()) return ["box.send"];
  const letters = (["y", "n"] as const).filter((letter) => requests.decisionFor(letter) !== null);
  return letters.map((letter) => ({
    keys: `${letter} Enter`,
    label: letter === "y" ? "allow" : "decline",
  }));
}

/** `^R` has something to do here. */
function goesOn(desk: Desk): boolean {
  const { handle, away } = desk;
  if (goneFrom(desk) !== null) return goneFrom(desk)?.open != null;
  const { resumable, setup, canRetryTurn } = handle.get();
  return (
    away() || resumable !== null || setup?.canRetry === true || canRetryTurn || canAskToGoOn(desk)
  );
}

const CHANGES: ReadonlySet<string> = new Set([
  "app.stop",
  "app.goOn",
  "thread.settle",
  "box.send",
  "box.other",
  "box.stash",
  "message.edit",
]);
/** Without what cannot be done here. `m` and Ctrl+K still have it, dim and with the reason. */
export function hintsOf(
  desk: Desk,
  acts: MarkedActs,
  suggests: string | null,
): ReadonlyArray<HintEntry> {
  const all = allHints(desk, acts, suggests);
  if (readsOnly(desk) === null || desk.box.mode()?.kind === "find") return all;
  return all.filter((entry) => {
    const id = typeof entry === "string" ? entry : "id" in entry ? entry.id : null;
    if (id === "message.remove") return acts.remove?.blocked === null;
    if (id === "page.enter") return !acts.enter?.sends;
    return id === null || !CHANGES.has(id);
  });
}
function allHints(desk: Desk, acts: MarkedActs, suggests: string | null): ReadonlyArray<HintEntry> {
  const { handle, box, requests } = desk;
  const request = requests.current();
  const where = desk.where();
  const mode = box.mode();
  if (mode?.kind === "find")
    return [
      "box.send",
      { keys: "↑↓", label: "older, newer" },
      { id: "page.other", label: "read here" },
      { id: "page.back", label: "back" },
    ];
  if (mode !== null) return ["box.send", { id: "page.back", label: "back" }, "box.newLine"];
  if (suggests !== null && where === "write")
    return [
      { keys: "Enter", label: suggests },
      { keys: "↑↓", label: "move" },
      { id: "page.back", label: "close" },
    ];
  // The machine does not take an answer, or not from here.
  const isClosed = desk.away() || readsOnly(desk) !== null;
  if (where === "request" && request && isClosed)
    return [
      ...(goesOn(desk) ? ["app.goOn"] : []),
      { id: "page.other", label: "write" },
      { id: "page.back", label: "read" },
    ];
  if (where === "request" && request) {
    const enter = requests.enterWords();
    const { of } = requests.steps();
    if (request.kind === "secret")
      return [
        { keys: "Enter", label: enter ?? "send" },
        ...(of > 1 ? [{ keys: "↑↓", label: "fields" }] : []),
        ...(requests.canComeFromSource() ? [{ keys: "^O", label: "from 1Password" }] : []),
        ...(requests.revealed() === null
          ? []
          : [{ keys: "^Y", label: requests.revealed() ? "hide" : "show" }]),
        { keys: "^X", label: "decline" },
        { id: "page.other", label: "write instead" },
        { id: "page.back", label: "read" },
      ];
    const all = requests.shortKeys().split(" ");
    // `a` and `p` allow more than this once, so they only mark their line.
    const wider = request.kind === "approval" ? all.filter((key) => /^[ap]$/u.test(key)) : [];
    const keys = all.filter((key) => !wider.includes(key)).join(" ");
    return [
      ...(keys === "" ? [] : [{ keys, label: requests.isMultiple() ? "choose" : "answer" }]),
      ...(wider.length > 0 && enter === null
        ? [{ keys: wider.join(" "), label: "then Enter" }]
        : []),
      ...(enter === null ? [] : [{ keys: "Enter", label: enter }]),
      {
        id: "page.other",
        label:
          request.kind === "plan"
            ? "say what to change"
            : requests.takesWords()
              ? "type an answer"
              : "write instead",
      },
      "app.stop",
      ...(of > 1 ? [{ keys: "←→", label: "questions" }] : []),
      ...(requests.canDismiss() ? [{ keys: "x", label: "dismiss" }] : []),
      { id: "page.back", label: "read" },
    ];
  }
  if (where === "read") {
    return [
      // Somebody waits for an answer, so the way to it comes first.
      ...(request && !isClosed ? [{ id: "page.other", label: "answer" }] : []),
      ...(goesOn(desk) ? ["app.goOn"] : []),
      ...(acts.edit === null && acts.remove === null ? ["page.step"] : []),
      ...(acts.enter ? [{ id: "page.enter", label: acts.enter.words }] : []),
      "message.edit",
      "message.remove",
      ...(acts.copy ? ["page.copy"] : []),
      ...(acts.edit === null && acts.remove === null ? ["thread.settle"] : []),
      ...(request && !isClosed ? [] : [{ id: "page.other", label: "write" }]),
      { id: "page.back", label: handle.get().parent ? "back" : "threads" },
      "turn.openAll",
      { id: "page.jump", label: "your messages" },
      "app.stop",
    ];
  }
  // Where Shift+Enter arrives as Enter, somebody has to be told before the message is gone.
  const needsNewLine =
    !desk.app.capabilities().fullKeyboard && !box.isEmpty() && !box.text().includes("\n");
  return [
    ...(box.isEmpty() && beginsAnew(desk) ? [{ keys: "⌫", label: "keep what was said" }] : []),
    ...(suggested(desk) === null
      ? answersFor(desk)
      : [
          { keys: "→", label: "take it" },
          { keys: "⌫", label: "drop it" },
        ]),
    ...(needsNewLine && !request ? ["box.newLine"] : []),
    "box.other",
    // Only where it helps: most drafts are sent at once.
    ...(box.isEmpty() ? ["box.stash"] : []),
    ...(goesOn(desk) || box.failedUploads() !== null ? ["app.goOn"] : []),
    // Then Tab is the way out, and Esc needs no place of its own.
    ...(request
      ? [
          {
            id: "page.other",
            label: isClosed ? "read" : box.isEmpty() ? "answer" : "back to the request",
          },
          "app.stop",
        ]
      : ["app.stop", { id: "page.back", label: "read" }]),
    "page.diff",
    "app.options",
    ...(needsNewLine && !request ? [] : ["box.newLine"]),
    ...(handle.get().running ? [] : ["app.new"]),
  ];
}

export function titleOf({ app, handle, row }: Desk): ReturnType<Page["title"]> {
  const now = row();
  const { parent } = handle.get();
  const place = { ...placeOf(app, now), always: true };
  if (parent !== null)
    return {
      text: `‹ ${parent.title}   ${now?.title ?? handle.get().title}`,
      ...place,
    };
  return {
    text: now?.title ?? handle.get().title,
    ...place,
  };
}

/** What `m` is about here. */
export function kindsOf(
  { reader, where }: Desk,
  { edit, remove }: MarkedActs,
): ReadonlyArray<string> {
  const item = where() === "read" ? reader.marked() : null;
  const isMessage =
    item?.kind === "attachment" ||
    (item?.kind === "entry" && (item.entry.kind === "message" || item.entry.kind === "tool"));
  return edit || remove || isMessage ? ["message", "thread"] : ["thread"];
}
