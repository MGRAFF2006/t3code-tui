/** What the agent waits for: an approval, questions, a secret, a report or a finished plan. State and keys; `request-sheet.ts` draws it. */
import { wrongChoice } from "../../client/areas/asks/choice.ts";
import type { KeyEvent } from "../../term/types.ts";
import type { Answer } from "../../client/types.ts";
import type { SecretRequest } from "../../client/areas/asks/types.ts";
import { isUnknown } from "./guest.ts";
import { choicesOf, letterOf } from "./request-choices.ts";
import type { Asked, Choice, Question, RequestHost, Requests } from "./request-types.ts";
import { createSecretFields } from "./secret.ts";
import { drawRequest, type Scroll } from "./request-sheet.ts";

/** Nobody has read it this soon, so keys do nothing yet. */
const GUARD_MS = 300;
/** The next in line stands where the last one stood, under the same finger. */
const NEXT_MS = 800;
/** `y`, `n` and numbers begin sentences too, so they answer only when nothing follows, also from somebody who types slowly. */
const HOLD_MS = 700;
/** Enter in the box still belongs to what was there before. */
const FRESH_MS = 1_000;

export const NOT_YET = "That cannot be answered yet. What it wants to do has not arrived.";
/** T3's own rule for agents that stand still until they have it. */
const NEEDS_ANSWER = "This question needs an answer. Answer it or stop the turn.";

/** What a key that waits is about to do. */
const ABOUT_TO: Readonly<Record<string, string>> = {
  "approval:y": "Allows it once",
  "approval:n": "Declines it",
  "guest:y": "Sends it",
  "guest:n": "Dismisses it",
  "offer:n": "Declines it",
  "guest:o": "Shows the files",
  "plan:1": "Implements it",
  "plan:2": "Implements it in a new thread",
};
const aboutTo = (request: Asked, step: number, { key, label }: Choice) => {
  if (request.kind !== "question") return ABOUT_TO[`${request.kind}:${key}`] ?? `Now: ${label}`;
  // The last of several still waits for Enter, so that all answers can be looked over.
  const isLast = request.questions.length > 1 && step + 1 === request.questions.length;
  return `${isLast ? "Chooses" : "Answers"}: ${label}`;
};

const typedAs = (answer: Answer | undefined) =>
  [answer?.text, ...(answer?.attachments ?? []).map(({ name }) => `[${name}]`)]
    .filter(Boolean)
    .join(" ");

export function createRequests(host: RequestHost): Requests {
  let all: ReadonlyArray<Asked> = [];
  let mark: number | null = null;
  let step = 0;
  let answers: Record<string, Answer> = {};
  let readyAt = 0;
  /** The one whose answer is on its way. */
  let sending: string | null = null;
  const fields = createSecretFields();
  const scroll: Scroll = { top: 0, most: 0, page: 1, choices: 0 };

  const current = () => all[0] ?? null;
  const asked = () => {
    const request = current();
    return request?.kind === "question" ? request.questions[step] : undefined;
  };
  let appearedAt = -Infinity;
  /** Keys that answer, or came before anybody could read what is asked, and when. `undo` takes ticks off again. */
  let letter: { text: string; at: number; undo?: () => void } = { text: "", at: -Infinity };
  /** The answer that was pressed and waits for the end of the word. */
  let pending: {
    readonly run: () => void;
    readonly key: string;
    readonly index: number | null;
  } | null = null;
  const guard = (next: boolean) => {
    appearedAt = host.now();
    const wait = next ? NEXT_MS : GUARD_MS;
    readyAt = appearedAt + wait;
    host.later(wait, host.redraw);
  };
  const flush = () => {
    const run = pending?.run;
    pending = null;
    run?.();
  };
  const pend = (key: string, index: number | null, run: () => void) => {
    const mine = { key, index, run };
    pending = mine;
    if (index !== null) mark = index;
    host.later(HOLD_MS, () => {
      if (pending === mine) flush();
    });
    host.redraw();
  };
  const takeBack = () => {
    pending = null;
    letter.undo?.();
    mark = null;
    letter = { text: "", at: -Infinity };
    host.redraw();
  };
  const restart = () => {
    mark = null;
    letter = { text: "", at: -Infinity };
    scroll.top = 0;
    scroll.choices = 0;
  };

  const choices = () =>
    choicesOf(current(), {
      question: asked(),
      chosen: answers[asked()?.id ?? ""]?.selected ?? [],
      permissions: host.permissions,
      offer: host.offer.choices,
      shown: fields.shown,
    });

  const answered = (question: Question["questions"][number]) => {
    const answer = answers[question.id];
    return (
      answer !== undefined &&
      (answer.selected.length > 0 || answer.text !== "" || (answer.attachments?.length ?? 0) > 0)
    );
  };
  const send = async (id: string, work: () => Promise<boolean>) => {
    if (sending === id) return;
    sending = id;
    host.redraw();
    if (!(await work()) && sending === id) sending = null;
    host.redraw();
  };

  const goTo = (next: number) => {
    step = next;
    restart();
    // Coming back to an answer finds the bar on it.
    const now = asked();
    const given = now && !now.multiple ? answers[now.id]?.selected[0] : undefined;
    if (given !== undefined) mark = now!.options.findIndex(({ value }) => value === given);
    host.redraw();
  };
  /** The next question, or all answers go out after the last one. */
  const advance = () => {
    const request = current();
    const now = asked();
    if (request?.kind !== "question" || !now) return;
    const problem = wrongChoice([now], answers);
    if (problem !== null) {
      const { length } = answers[now.id]?.selected ?? [];
      host.fail(`${problem} ${length} ${length === 1 ? "is" : "are"} chosen.`);
      return;
    }
    if (now.required && !now.mayBeNone && !answered(now)) {
      host.fail(now.options.length > 0 ? "Choose an answer first." : "Type an answer first.");
      return;
    }
    if (step + 1 < request.questions.length) {
      goTo(step + 1);
      return;
    }
    const open = request.questions.findIndex(
      (each) => each.required && !each.mayBeNone && !answered(each),
    );
    if (open >= 0) {
      goTo(open);
      return;
    }
    const given = Object.fromEntries(
      request.questions.flatMap((each) =>
        answered(each)
          ? [[each.id, answers[each.id]!]]
          : // Nothing chosen says "none of these", and T3 has to hear it.
            each.mayBeNone
            ? [[each.id, { selected: [], text: "" }]]
            : [],
      ),
    );
    void send(request.id, () => host.answer(request, given));
  };

  /** Says why it cannot be answered, and whether it can. */
  const open = (): boolean => {
    const request = current();
    if (request === null || sending === request.id) return false;
    const reason = host.closed() ?? ("blocked" in request ? request.blocked : null);
    if (reason !== null) host.fail(reason);
    return reason === null;
  };

  const choose = (index: number) => {
    const request = current();
    if (request !== null && isUnknown(request)) return host.browse();
    // Reading needs no connection to the agent.
    if (request?.kind === "guest" && choices()[index]?.key === "o")
      return host.lookAtFiles(request);
    if (request === null || !open()) return;
    if (request.kind === "offer") {
      host.offer.answer(request.offer, choices()[index]?.key === "y");
      return;
    }
    if (request.kind === "guest") {
      const answer = choices()[index]?.key === "y" ? "send" : "dismiss";
      void send(request.id, () => host.guest(request, answer));
      return;
    }
    if (request.kind === "approval") {
      const decision = request.decisions[index];
      if (decision) void send(request.id, () => host.decide(request, decision));
      return;
    }
    if (request.kind === "plan") {
      void send(request.id, () => host.implement(request, index === 0 ? "here" : "new thread"));
      return;
    }
    if (request.kind === "secret") {
      fields.goTo(index);
      host.redraw();
      return;
    }
    if (request.kind === "feedback") {
      const answer = choices()[index]?.answer;
      if (answer) void send(request.id, () => host.report(request, answer));
      return;
    }
    const now = asked();
    const option = now?.options[index];
    if (!now || !option) return;
    const before = answers[now.id]?.selected ?? [];
    const selected = !now.multiple
      ? [option.value]
      : before.includes(option.value)
        ? before.filter((value) => value !== option.value)
        : [...before, option.value];
    answers = { ...answers, [now.id]: { selected, text: "" } };
    // The last of several waits for Enter, so that all answers can be looked over.
    if (now.multiple || (request.questions.length > 1 && step + 1 === request.questions.length)) {
      mark = index;
      host.redraw();
    } else advance();
  };

  const keepsOpen = () => {
    const request = current();
    return request?.kind === "question" && !request.dismissible ? NEEDS_ANSWER : null;
  };
  const dismiss = () => {
    const request = current();
    if (request?.kind !== "question") return;
    const reason = keepsOpen();
    if (reason !== null) host.fail(reason);
    else if (open()) void send(request.id, () => host.dismiss(request));
  };

  /** Everything that is text belongs to the field. Up, down and Enter go through the fields. */
  const secretKey = (request: SecretRequest, event: KeyEvent): boolean => {
    // What is typed while the field appears is meant for it. Only what sends or declines waits a moment.
    if (host.now() < readyAt && (event.key === "enter" || event.ctrl)) return true;
    if (event.key === "o" && event.ctrl && host.fromSource.possible(request)) {
      host.fromSource.ask(request);
      return true;
    }
    if (event.key === "y" && event.ctrl) fields.reveal();
    else if (event.key === "up" || event.key === "down")
      fields.goTo(fields.at() + (event.key === "up" ? -1 : 1));
    else if (event.key === "x" && event.ctrl) {
      if (open()) void send(request.id, () => host.secret(request, null));
    } else if (event.key === "enter") {
      if (!fields.isLast()) fields.goTo(fields.at() + 1);
      else if (fields.missing() >= 0) {
        fields.goTo(fields.missing());
        host.fail(`${request.fields[fields.at()]!.label} is still empty.`);
      } else if (open()) void send(request.id, () => host.secret(request, fields.values()));
    } else if (!fields.type(event)) return false;
    host.redraw();
    return true;
  };

  const enter = () => {
    const request = current();
    const now = asked();
    if (request?.kind !== "question" || !now) {
      if (mark !== null) choose(mark);
      return;
    }
    if (!open()) return;
    if (
      !now.multiple &&
      mark !== null &&
      !answers[now.id]?.selected.includes(now.options[mark]!.value)
    )
      choose(mark);
    else if (now.multiple && mark !== null && !answered(now)) choose(mark);
    else if (answered(now) || !now.required || now.mayBeNone) advance();
  };

  return {
    current,
    update: (next) => {
      const before = current()?.id;
      // Another request must not take the place of the one somebody is answering.
      const found = next.find(({ id }) => id === before);
      // Only a guest gives way, because the agent cannot go on without its answer.
      const same = found?.kind === "guest" && next[0]?.kind !== "guest" ? undefined : found;
      all = same ? [same, ...next.filter((each) => each !== same)] : next;
      const now = current();
      if (now?.id === before) return;
      sending = null;
      pending = null;
      letter = { text: "", at: -Infinity };
      step = 0;
      answers = {};
      fields.start(now?.kind === "secret" ? now : null);
      restart();
      guard(before !== undefined);
    },
    decisionFor: (letter) => {
      const request = current();
      if (request?.kind !== "approval") return null;
      return request.decisions.find((each) => letterOf(each) === letter) ?? null;
    },
    numbered: (text) => {
      const request = current();
      if (request === null || asked()?.multiple) return null;
      if (request.kind !== "plan" && request.kind !== "question") return null;
      const index = choices().findIndex(({ key }) => key !== "" && key === text.trim());
      const choice = choices()[index];
      return choice ? { label: choice.label, choose: () => choose(index) } : null;
    },
    skip: () => {
      const request = current();
      const now = asked();
      if (request?.kind !== "question" || request.questions.length < 2 || !now) return null;
      if (answered(now) || (now.required && !now.mayBeNone)) return null;
      return () => {
        if (open()) advance();
      };
    },
    answerWith: (letter) => {
      const request = current();
      if (request?.kind !== "approval") return;
      choose(request.decisions.findIndex((each) => letterOf(each) === letter));
    },
    shortKeys: () =>
      choices()
        .map(({ key }) => key)
        .filter(Boolean)
        .join(" "),
    enterWords: () => {
      const request = current();
      const now = asked();
      if (request?.kind === "secret") return fields.isLast() ? "send" : "next";
      if (pending !== null) return pending.key === "x" ? "dismiss it" : "now";
      if (request?.kind !== "question" || !now) return mark === null ? null : "choose";
      // Enter does nothing then but to say how many it takes.
      if (wrongChoice([now], answers) !== null) return null;
      if (!answered(now) && now.mayBeNone) return mark === null ? "none of these" : "choose";
      if (!answered(now) && now.required) return mark === null ? null : "choose";
      return step + 1 < request.questions.length ? (answered(now) ? "next" : "skip") : "send";
    },
    takesWords: () => {
      const request = current();
      return request?.kind === "plan" || asked()?.freeText === true;
    },
    question: () => {
      const request = current();
      const now = asked();
      return request?.kind === "question" && now ? { request: request.id, id: now.id } : null;
    },
    answerInWords: (text, files = []) => {
      const now = asked();
      if (!now || !open()) return;
      answers = {
        ...answers,
        [now.id]: { selected: [], text, ...(files.length > 0 && { attachments: files }) },
      };
      advance();
    },
    steps: () => {
      const request = current();
      if (request?.kind === "secret") return { at: fields.at(), of: request.fields.length };
      return { at: step, of: request?.kind === "question" ? request.questions.length : 1 };
    },
    isMultiple: () => asked()?.multiple === true,
    isFresh: () => current() !== null && host.now() - appearedAt < FRESH_MS,
    noticed: () => {
      appearedAt = -Infinity;
      pending = null;
    },
    dismiss,
    keepsOpen,
    canComeFromSource: () => {
      const request = current();
      return request?.kind === "secret" && host.fromSource.possible(request);
    },
    revealed: () => fields.revealed(),
    canDismiss: () => {
      const request = current();
      return request?.kind === "question" && request.dismissible;
    },
    line: () => fields.line(),
    paste: (event) => {
      const typed = current()?.kind === "secret" && fields.type(event);
      if (typed) host.redraw();
      return typed;
    },
    key: (event) => {
      const asks = current();
      if (asks?.kind === "secret" && event.key !== "escape" && event.key !== "tab")
        return secretKey(asks, event);
      if (event.ctrl || event.alt || event.key === "escape" || event.key === "tab") {
        if (pending === null) return false;
        // Whoever turns away takes it back. No word goes on with the other keys, so the letter was an answer.
        const turns = event.key === "escape" || event.key === "tab" || event.key === "c";
        if (turns) takeBack();
        else flush();
        return event.key === "escape";
      }
      const request = current();
      if (request === null) return false;
      const now = host.now();
      const isLetter =
        event.key === "space" || (event.text !== null && [...event.key].length === 1);
      const isDigit = /^\d$/u.test(event.key);
      const text = event.key === "space" ? " " : (event.text ?? "");
      const isTick = (key: string) =>
        asked()?.multiple === true && choices().some((choice) => choice.key === key);
      const follows = isLetter && now - letter.at < HOLD_MS;
      // Several ticks after each other. They come off again when a word follows them.
      if (follows && letter.undo && isTick(event.key)) {
        letter = { ...letter, text: letter.text + text, at: now };
        choose(choices().findIndex(({ key }) => key === event.key));
        return true;
      }
      // The same letter once more is somebody who thinks that the first one did nothing.
      if (follows && (text !== letter.text || isDigit)) {
        const word = letter.text + text;
        takeBack();
        host.write(word);
        return true;
      }
      // Nobody has read it yet.
      if (now < readyAt) {
        if (isLetter && event.key !== "space") letter = { text, at: now };
        return true;
      }
      if (pending !== null) {
        if (event.key === "enter") {
          flush();
          return true;
        } else if (event.key === "backspace") {
          takeBack();
          return true;
        } else if (isLetter && event.key !== pending.key) {
          const word = pending.key + text;
          takeBack();
          host.write(word);
          return true;
        } else pending = null;
      }
      const rows = choices();
      switch (event.key) {
        case "up":
        case "down": {
          const from = mark ?? (event.key === "up" ? rows.length : -1);
          mark = Math.max(0, Math.min(rows.length - 1, from + (event.key === "up" ? -1 : 1)));
          host.redraw();
          return true;
        }
        case "pageup":
        case "pagedown":
        case "space": {
          const by = event.key === "pageup" ? -scroll.page : scroll.page;
          scroll.top = Math.max(0, Math.min(scroll.most, scroll.top + by));
          host.redraw();
          return true;
        }
        case "enter":
          enter();
          return true;
        case "left":
        case "right": {
          const { of } = { of: request.kind === "question" ? request.questions.length : 1 };
          if (event.key === "left" && step > 0) goTo(step - 1);
          else if (event.key === "right" && step + 1 < of) advance();
          return true;
        }
        case "x":
          if (request.kind !== "question") break;
          letter = { text, at: now };
          pend("x", null, dismiss);
          return true;
      }
      const index = rows.findIndex(({ key }) => key !== "" && key === event.key);
      if (index < 0) {
        // `?` still shows the keys and `/` still finds. Any other letter begins a word, and words are for the box.
        if (!isLetter || event.key === "?" || event.key === "/") return false;
        if (request.kind === "approval" && request.loading && "yap".includes(event.key)) {
          letter = { text, at: now };
          host.fail(NOT_YET);
          return true;
        }
        takeBack();
        host.write(text);
        return true;
      }
      letter = { text, at: now };
      // What lasts longer than this once is marked first, and Enter confirms it.
      const isMarked =
        (request.kind === "approval" && (event.key === "a" || event.key === "p")) ||
        // What goes out with the conversation is shown before it does.
        (request.kind === "feedback" && event.key === "2" && mark !== index);
      if (isMarked) {
        mark = index;
        host.redraw();
        return true;
      }
      if (asked()?.multiple) {
        const before = answers;
        letter = {
          ...letter,
          undo: () => {
            answers = before;
          },
        };
        choose(index);
      } else pend(event.key, index, () => choose(index));
      return true;
    },
    dock: (hasKeys, typing) => {
      const request = current();
      if (request === null) return null;
      // Dim keys do nothing yet.
      const focused = hasKeys && (request.kind === "secret" || host.now() >= readyAt);
      return drawRequest({
        request,
        from: host.from(request),
        change: host.change(request),
        offerTitle: request.kind === "offer" ? host.offer.title(request.offer) : "",
        others: all.length - 1,
        step,
        choices: choices().map((choice, index) =>
          index === pending?.index ? { ...choice, label: aboutTo(request, step, choice) } : choice,
        ),
        typed: asked() ? typedAs(answers[asked()!.id]) : "",
        mark: !focused ? null : request.kind === "secret" ? fields.at() : mark,
        focused,
        typing,
        sending: sending === request.id,
        closed: host.closed(),
        isHiding: host.isHiding(),
        scroll,
        onChoose: (index) => {
          pending = null;
          mark = index;
          choose(index);
        },
        onScroll: (by) => {
          scroll.top = Math.max(0, Math.min(scroll.most, scroll.top + by));
          host.redraw();
        },
      });
    },
  };
}
