/** What Enter and Ctrl+S do with the text of the box. */
import type { Delivery, Result, SendResult } from "../../client/types.ts";
import { clockTime, count } from "../format.ts";
import type { Sent } from "./box.ts";
import { whenBack } from "./came-late.ts";
import type { Commands } from "./commands.ts";
import { beginsAnew, setFresh } from "./fresh.ts";
import { goneFrom } from "./moved.ts";
import { NEXT_IN_LINE, takesNothing, takesNow } from "./marked.ts";
import { isStillComing } from "./kept.ts";
import { NOT_YET } from "./request.ts";
import type { Question } from "./request-types.ts";
import type { Desk } from "./types.ts";
import { NO, once, soundsLikeYes, YES } from "./yes.ts";

const ONLY_CHOICES = "This question only takes its own answers: Tab leads to them";
const QUEUED_AFTER_MS = 400;
/** A double press is one Enter. */
const AGAIN_MS = 300;

export interface Sending {
  /** The text in the box is one of the answers that the request on the screen names. */
  readonly isAnswer: () => boolean;
  /** Another request, or none: what was said about the last one is not true any more. */
  readonly requestTurned: () => void;
  readonly submit: (how: "enter" | "other") => void;
  readonly words: (how: "enter" | "other") => string;
  readonly canOther: () => boolean;
  readonly failed: (sent: Sent, message: string) => "back" | "kept";
  /** Sends the first message that waits. null when there is none. */
  readonly sendQueued: () => (() => void) | null;
  /** The rule above the box says so while the text means something else than a message. */
  readonly meaning: (width: number) => string | null;
  /** Approvals that Enter declines with this text. */
  readonly declines: () => number;
}

/** What the setting for Enter means for this thread right now. */
export function deliveryOf(
  { app, handle }: Pick<Desk, "app" | "handle">,
  how: "enter" | "other",
): Delivery {
  const { running, deliveries } = handle.get();
  if (!running) return "send";
  const enter = app.settings().enterWhileWorking;
  const wanted = how === "enter" ? enter : enter === "queue" ? "steer" : "queue";
  return deliveries.includes(wanted)
    ? wanted
    : (deliveries.find((each) => each === "queue") ?? deliveries[0] ?? "send");
}

export function createSending(desk: Desk, commands: Commands): Sending {
  const { app, handle, box, requests, reader } = desk;

  const approvals = () => handle.get().requests.filter(({ kind }) => kind === "approval");
  const isApproval = () => requests.current()?.kind === "approval" && !desk.begunBefore();
  /** Words for a subagent would go to this thread, so they decline nothing there. */
  const isOwnApproval = () => isApproval() && desk.askedBy() === null;
  const declines = () => (isOwnApproval() ? approvals().length : 0);
  const answers = () =>
    requests.current()?.kind === "question" && requests.takesWords() && !desk.begunBefore();
  /** Words that are no answer to a question of this thread, because it only takes its own answers. */
  const besides = (): { readonly id: Question["id"]; readonly closes: boolean } | null => {
    const request = requests.current();
    if (request?.kind !== "question" || requests.takesWords()) return null;
    if (desk.begunBefore() || desk.askedBy() !== null) return null;
    return { id: request.id, closes: request.dismissible };
  };
  /** Habit types `y` and Enter. A single word that can only be an answer is one. */
  const plainAnswer = (): "y" | "n" | null => {
    if (requests.current()?.kind !== "approval") return null;
    const word = once(box.text()).toLowerCase();
    return YES.has(word) ? "y" : NO.has(word) ? "n" : null;
  };
  /** The yes in words that Enter did nothing with, for which request, and when. */
  let held: { readonly by: string; readonly at: number } = { by: "", at: -Infinity };
  const heldBy = () => `${requests.current()?.id}:${box.text()}`;
  /** It sounds like a yes and would decline. */
  const isHeldYes = () =>
    declines() > 0 &&
    plainAnswer() === null &&
    box.files().length === 0 &&
    soundsLikeYes(box.text()) &&
    held.by !== heldBy();
  let toldOf: string | null = null;
  /** A question that only takes its own answers. T3's own apps let nobody type there. */
  const isOnlyChoices = () => !box.isEmpty() && besides()?.closes === false;
  /** The same habit with any other key of the list above the box. An answer written out was meant for what it was typed at. */
  const offered = () => {
    const text = once(box.text());
    if (box.files().length > 0 || (desk.begunBefore() && text.length > 2)) return null;
    return requests.offered(text);
  };
  /** What was said about the request on the screen. */
  let said: string | null = null;
  const sayOfRequest = (text: string) => {
    said = text;
    app.say(text, true);
  };
  /** With files it is a message. */
  const ownCommand = () => (box.files().length === 0 ? commands.own(box.text()) : null);
  const firstQueued = () => handle.get().entries.find((entry) => entry.kind === "queued");
  const holds = () => box.mode() === null && !box.isEmpty() && desk.holdsBack();
  const toAgent = (): Delivery =>
    handle.get().running && handle.get().deliveries.includes("steer") ? "steer" : deliver("enter");
  const sendQueued = () => {
    const first = firstQueued();
    if (first === undefined || desk.away()) return null;
    return () => {
      const why = takesNothing(desk, NEXT_IN_LINE);
      if (why === null) void app.act(() => handle.sendQueuedNow(first.key), { say: "Sent now." });
      else app.fail(why);
    };
  };
  /** Ctrl+S is the habit for "now". Where that cannot be it says so, instead of doing something else with the text. */
  const notNow = (): string | null => {
    if (desk.away() || box.mode() !== null || holds() || answers() || declines() > 0) return null;
    if (isOnlyChoices()) return null;
    return box.isEmpty() || app.settings().enterWhileWorking === "steer"
      ? null
      : takesNothing(desk, "Enter puts it in line.");
  };

  /** What Enter does with these words the next time. */
  const again = (): string => {
    const chosen = offered();
    if (chosen !== null) return `answers: ${chosen.label}`;
    const plain = plainAnswer();
    if (plain !== null) return plain === "y" ? "allows it once" : "declines it";
    const number = declines();
    if (number > 0) return `declines ${number > 1 ? `all ${number}` : "it"} and sends your words`;
    if (answers()) return "answers with your words";
    const question = besides();
    if (question !== null)
      return question.closes
        ? "dismisses it and sends your words"
        : "says what this question takes";
    return deliver("enter") === "queue" ? "puts your words in line" : "sends your words";
  };

  const deliver = (how: "enter" | "other"): Delivery =>
    // T3 never puts such a message into a turn that runs.
    handle.get().running && (declines() > 0 || beginsAnew(desk)) ? "queue" : deliveryOf(desk, how);

  const failed: Sending["failed"] = (sent, message) => {
    // A refused message stands in the conversation with its reason. Everything else goes back into the box.
    const kept = handle
      .get()
      .entries.find((entry) => entry.kind === "unconfirmed" && entry.text === sent.text);
    if (!kept) box.putBack(sent);
    app.fail(
      message,
      kept &&
        (() =>
          void handle.retryUnconfirmed(kept.key).then((again) => {
            if (!again.ok) app.fail(again.message);
          })),
    );
    return kept ? "kept" : "back";
  };
  /** T3 says that it took the words, not that they only wait. That shows a moment later. */
  const sayIfQueued = (before: string, text: string) => {
    const waiting = () =>
      handle.get().entries.flatMap((entry) => (entry.kind === "queued" ? [entry] : []));
    const known = new Set(waiting().map(({ key }) => key));
    return () =>
      app.clock.later(QUEUED_AFTER_MS, () => {
        if (waiting().some((entry) => !known.has(entry.key) && entry.text.trim().endsWith(text)))
          app.say(`${before} Your words wait in line until the agent is done.`);
      });
  };
  const go = (work: (text: string) => Promise<SendResult>) => {
    const sent = box.take();
    reader.toEnd();
    void work(sent.text).then((result) => {
      if (!result.ok) failed(sent, result.message);
    });
  };

  /** Back to before this message, then the changed text goes out. The draft that waited aside comes back. */
  const sendFrom = (key: string, files: boolean) => {
    const entry = handle.get().entries.find((each) => each.key === key);
    if (entry?.kind !== "message") return;
    const text = box.text().trimEnd();
    box.leave();
    const draft = box.take();
    handle.draft.set("");
    const work = async (): Promise<Result> => {
      const back = await handle.rewind(entry.id, { files });
      if (!back.ok) return back;
      // The old attachments stand in the draft now and go along with the new text.
      box.replace(text);
      const sent = box.take();
      const result = await handle.send(sent.text, "send");
      if (!result.ok) failed(sent, result.message);
      return { ok: true };
    };
    reader.toEnd();
    const { isHere } = whenBack(desk);
    void app.busy(`Going back to ${clockTime(entry.at)}`, work()).then((result) => {
      box.putBack(draft);
      if (result.ok) return;
      if (isHere()) {
        box.enter({ kind: "from", key, text });
        desk.go("write");
      } else box.putBack(box.made(text));
      app.fail(result.message);
    });
  };
  const askFrom = (key: string) => {
    const { entries } = handle.get();
    const index = entries.findIndex((entry) => entry.key === key);
    const entry = entries[index];
    if (entry?.kind !== "message") return;
    if (box.text().trim() === "") {
      app.fail("There is nothing to send. Esc goes back.");
      return;
    }
    const { isHere } = whenBack(desk);
    void handle.canRewind(entry.id).then((can) => {
      if (can === null) {
        app.fail("The thread cannot go back to this message any more.");
        return;
      }
      if (!isHere("Not sent from there, because you went on. Your change is still in its box."))
        return;
      const later = entries
        .slice(index + 1)
        .filter((each) => each.kind === "message" && each.from !== "agent").length;
      app.open({
        kind: "choose",
        title: `Edit from ${clockTime(entry.at)}`,
        text:
          later === 0
            ? "The answer to it leaves the thread."
            : `The answer to it and ${count(later, "later message")} of yours leave the thread.`,
        answers: [
          { key: "n", label: "Do not send it", run: () => {} },
          {
            key: "1",
            label: "Keep the files as they are",
            run: () => sendFrom(key, false),
          },
          ...(can.files
            ? [{ key: "2", label: "Also restore the files", run: () => sendFrom(key, true) }]
            : []),
        ],
      });
    });
  };

  return {
    declines,
    failed,
    isAnswer: () => !desk.begunBefore() && offered() !== null,
    requestTurned: () => {
      if (said !== null) app.unsay(said);
      said = null;
    },
    sendQueued,
    canOther: () => {
      if (box.mode() !== null || goneFrom(desk) !== null) return false;
      if (holds() || isOnlyChoices()) return !desk.away();
      // Then the same key brings back what was put aside.
      if (box.isEmpty() && app.client.stash.get().length > 0) return false;
      // Whatever it would do later, now it only waits, and Enter says that.
      if (desk.away()) return false;
      if (notNow() !== null) return true;
      return (
        handle.get().running &&
        !answers() &&
        (declines() > 0 ||
          deliver("other") !== deliver("enter") ||
          (!box.isEmpty() && !takesNow(desk)))
      );
    },
    submit: (how) => {
      const mode = box.mode();
      const gone = mode?.kind === "find" ? null : goneFrom(desk);
      if (gone !== null) {
        if (box.isEmpty() && gone.open !== null) gone.open();
        else gone.refuse();
        return;
      }
      if (mode !== null) {
        if (how === "other") return;
        if (mode.kind === "answer") {
          const files = box.files();
          const text = box.text().trim();
          if (text === "" && files.length === 0) return;
          // Asked before the box is emptied, here and below, so that nothing typed is lost.
          const why = requests.refusal();
          if (why !== null) return app.fail(why);
          box.leave("keep");
          mode.files?.draft.set("");
          box.clear();
          if (text !== "") sayIfQueued("Answered.", text)();
          requests.answerInWords(text, files);
          if (requests.current() !== null) desk.go("request");
        } else if (mode.kind === "queued") desk.edit.save(mode.key);
        else if (mode.kind === "from") askFrom(mode.key);
        else desk.find.go("older");
        return;
      }
      const refusal = how === "other" ? notNow() : null;
      if (refusal !== null) return app.fail(refusal);
      if (desk.edit.justEnded() && !box.isEmpty()) {
        app.say("Not sent. This is a new message now, Enter again sends it.");
        return;
      }
      if (box.text().trim() === "" && box.line().document.pieces.length === 0) {
        if (how === "enter" && answers() && !requests.justAsked()) requests.skip()?.();
        return;
      }
      if (how === "enter" && desk.justMoved()) {
        app.say("Nothing was sent. Enter again sends this.");
        return;
      }
      if (how === "enter" && requests.justAsked() && desk.where() === "write") {
        sayOfRequest(`Nothing was sent, because a request just came. Enter again ${again()}.`);
        return;
      }
      // T3 closes what waits when a message comes, and nobody has seen it yet.
      if (how === "enter" && isStillComing(desk) && toldOf !== box.text()) {
        toldOf = box.text();
        app.say(
          "Nothing was sent. This thread waits for your answer, but what it asks is not here yet. Enter again sends this as a message.",
          true,
        );
        return;
      }
      if (holds()) {
        if (how === "enter")
          app.say("Nothing was sent. Tab enters the secret, ^S sends this text.");
        else go((text) => handle.send(text, toAgent()));
        return;
      }
      const own = how === "enter" ? ownCommand() : null;
      if (own !== null) {
        box.clear();
        own.run();
        return;
      }
      const choice = how === "enter" ? offered() : null;
      if (choice !== null) {
        const isOver = requests.current()?.kind === "approval";
        const why = requests.refusal();
        if (why !== null) return app.fail(why);
        box.clear();
        choice.choose();
        if (!isOver && requests.current() !== null) desk.go("request");
        return;
      }
      if (how === "enter" && answers()) {
        const text = box.text().trim();
        const why = requests.refusal();
        if (why !== null) return app.fail(why);
        box.clear();
        sayIfQueued("Answered.", text)();
        requests.answerInWords(text);
        if (requests.current() !== null) desk.go("request");
        return;
      }
      const question = how === "enter" ? besides() : null;
      if (question?.closes) {
        go(async (text) => {
          const closed = await handle.dismiss(question.id);
          return closed.ok ? handle.send(text, toAgent()) : closed;
        });
        return;
      }
      if (question !== null) {
        const other = toAgent() === "queue" ? "puts this in line" : "sends this to the agent";
        sayOfRequest(`Nothing was sent. ${ONLY_CHOICES}, ^S ${other}.`);
        return;
      }
      const isDouble = held.by === heldBy() && app.clock.now() - held.at < AGAIN_MS;
      if (how === "enter" && (isHeldYes() || isDouble)) {
        if (!isDouble) held = { by: heldBy(), at: app.clock.now() };
        sayOfRequest(
          "Nothing done: only y, yes or ja allows. Enter again declines and sends this.",
        );
        return;
      }
      const plain = how === "enter" ? plainAnswer() : null;
      if (plain !== null) {
        if (requests.decisionFor(plain) === null) {
          app.fail(NOT_YET);
          return;
        }
        const why = requests.refusal();
        if (why !== null) return app.fail(why);
        box.clear();
        requests.answerWith(plain);
        return;
      }
      if (how === "enter" && declines() > 0) {
        const host = desk.host();
        if (desk.away()) {
          app.fail(
            `${host?.label ?? "The machine"} is not connected. Nothing was declined, and your text is still here.`,
          );
          return;
        }
        const shown = approvals().map(({ id }) => id);
        const words = box.text().trim();
        for (const request of approvals())
          if (request.kind === "approval")
            desk.refused.add(request, words, desk.appearedAt(request.id));
        const tell = sayIfQueued("Declined.", words);
        go(async (text) => {
          const sent = await handle.redirect(text, shown);
          if (sent.ok) tell();
          return sent;
        });
        return;
      }
      if (handle.get().parent?.readOnly) {
        app.fail("This agent takes no messages. Write to the parent thread.");
        return;
      }
      const delivery = isOnlyChoices() ? toAgent() : deliver(how);
      const fresh = beginsAnew(desk);
      setFresh(desk, false);
      go(async (text) => {
        const sent = await handle.send(text, delivery, { fresh });
        if (!sent.ok && fresh) setFresh(desk, true);
        if (sent.ok && delivery === "steer" && sent.delivery === "queue")
          app.say("Queued, because the agent takes nothing in the middle of this.");
        return sent;
      });
    },
    words: (how) => {
      const mode = box.mode();
      const gone = mode?.kind === "find" ? null : goneFrom(desk);
      if (gone !== null)
        return box.isEmpty() && gone.open ? `open on ${gone.machine}` : "sends nothing";
      if (mode !== null)
        return mode.kind === "queued"
          ? box.text().trim() === "" && box.files().length === 0
            ? "remove it"
            : "save"
          : mode.kind === "answer"
            ? "answer"
            : mode.kind === "from"
              ? "send from here"
              : "older";
      if (how === "other" && notNow() !== null) return "";
      if (how === "other" && isOnlyChoices() && !desk.away())
        return toAgent() === "queue" ? "queue" : "send to the agent";
      if (how === "enter" && isHeldYes()) return "";
      if (holds()) return how === "enter" ? "sends nothing" : "send to the agent";
      const own = how === "enter" ? ownCommand() : null;
      if (own !== null) return own.words;
      if (how === "enter" && offered() !== null) return "answer";
      if (how === "enter" && answers()) {
        const { at, of } = requests.steps();
        if (box.isEmpty()) return requests.skip() === null ? "" : at + 1 < of ? "skip" : "send";
        return at + 1 < of ? "next" : "answer";
      }
      const question = how === "enter" ? besides() : null;
      if (question !== null) return question.closes ? "dismiss and send" : "";
      const plain = how === "enter" ? plainAnswer() : null;
      if (plain !== null) return plain === "y" ? "allow once" : "decline";
      if (how === "enter" && declines() > 0)
        return firstQueued() ? "decline, then pass on" : "decline and send";
      if (desk.away()) return "send later";
      const delivery = deliver(how);
      return delivery === "restart" ? "stop and send" : delivery;
    },
    meaning: (width) => {
      const mode = box.mode();
      if (goneFrom(desk) !== null) return null;
      if (mode?.kind === "queued") return "Edit the queued message";
      if (mode?.kind === "answer") return "Enter answers with these words";
      if (mode?.kind === "from") {
        const entry = handle.get().entries.find((each) => each.key === mode.key);
        return `Edit from ${entry ? clockTime(entry.at) : "here"}, later messages go`;
      }
      if (box.isEmpty()) return null;
      if (holds())
        return width < 70
          ? "Tab enters the secret. ^S sends this"
          : "Tab enters the secret. ^S sends this text to the agent";
      if (ownCommand() !== null) return null;
      const chosen = offered();
      if (chosen !== null) return `Enter answers: ${chosen.label}`;
      const plain = plainAnswer();
      if (plain !== null) return plain === "y" ? "Enter allows this once" : "Enter declines this";
      if (isHeldYes()) return "Enter does nothing yet: only y, yes or ja allows";
      const number = declines();
      // Whether it gets past those that wait depends on the agent.
      if (number > 0 && firstQueued())
        return `Enter declines ${number > 1 ? `all ${number}` : "this"} and passes your message on`;
      if (number > 0) {
        if (width < 70)
          return number > 1 ? `Enter declines all ${number} and sends` : "Enter declines and sends";
        return number > 1
          ? `Enter declines all ${number} and sends your message`
          : "Enter declines this and sends your message";
      }
      if (answers()) return "Enter answers with these words";
      if (beginsAnew(desk))
        return width < 70
          ? "The agent begins anew"
          : "The agent begins anew and sees nothing from before";
      const question = besides();
      if (question !== null)
        return question.closes ? "Enter dismisses the question and sends this" : ONLY_CHOICES;
      const unknown = commands.unknown(box.text());
      return unknown === null
        ? null
        : width < 70
          ? `The agent does not know ${unknown}`
          : `The agent does not know ${unknown}, Enter sends it as text`;
    },
  };
}
