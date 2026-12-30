/** What the agent waits for: an approval, questions, a secret, a report or a finished plan. State and keys; `request-sheet.ts` draws it. */
import type { PlanId } from "@t3tools/contracts/baseSchemas";
import type { KeyEvent } from "../../term/types.ts";
import type { Answer, Attachment, Request } from "../../client/types.ts";
import type { FeedbackRequest, SecretRequest } from "../../client/areas/asks/types.ts";
import type { GuestRequest } from "../../client/areas/guests/types.ts";
import type { TerminalEvent } from "../../term/types.ts";
import type { Block } from "../../ui/types.ts";
import type { Dock, PageLine } from "../types.ts";
import { guestChoices, isUnknown, UNKNOWN_CHOICES } from "./guest.ts";
import { createSecretFields } from "./secret.ts";
import { drawRequest, type Scroll } from "./request-sheet.ts";

/** Nobody has read it this soon, so keys do nothing yet. */
const GUARD_MS = 300;
/** Somebody types words at a request. Each letter starts this again. */
const LOCK_MS = 1_000;
/** The next in line stands where the last one stood, under the same finger. */
const NEXT_MS = 800;
/** An answer goes out when no further letter follows. With one it was a word. */
const WORD_MS = 200;
/** Enter in the box still belongs to what was there before. */
const FRESH_MS = 1_000;

/** T3's own rule for agents that stand still until they have it. */
const NEEDS_ANSWER = "This question needs an answer. Answer it or stop the turn.";

export type Approval = Extract<Request, { kind: "approval" }>;
export type Question = Extract<Request, { kind: "question" }>;
export type Decision = Approval["decisions"][number];
export interface PlanReady {
  readonly kind: "plan";
  readonly id: string;
  readonly planId: PlanId;
  readonly title: string;
}
export type Asked = Request | PlanReady | GuestRequest;

/** `y` once, `a` this session, `p` this project, `n` decline, whatever order the provider sends. */
export function letterOf({ id, project }: Decision): string {
  if (project) return "p";
  if (id === "accept") return "y";
  if (id === "acceptForSession") return "a";
  return id === "decline" ? "n" : "";
}

export interface Choice {
  /** Empty: only the arrows and Enter reach it. */
  readonly key: string;
  readonly label: string;
  readonly note?: string | undefined;
  readonly warning?: boolean;
  /** Set where more than one can be chosen. */
  readonly chosen?: boolean | undefined;
  readonly answer?: "send" | "send with conversation" | "decline";
}

export interface RequestHost {
  readonly now: () => number;
  readonly later: (milliseconds: number, run: () => void) => void;
  /** Resolves to false when it did not work, so that it can be answered again. */
  readonly decide: (request: Approval, decision: Decision) => Promise<boolean>;
  readonly answer: (
    request: Question,
    answers: Readonly<Record<string, Answer>>,
  ) => Promise<boolean>;
  readonly dismiss: (request: Question) => Promise<boolean>;
  readonly implement: (plan: PlanReady, where: "here" | "new thread") => Promise<boolean>;
  /** What the edit would change, null when T3 does not know. */
  readonly change: (request: Asked) => Block | "loading" | null;
  /** The subagent that asks. null for the thread itself. */
  readonly from: (request: Asked) => string | null;
  readonly secret: (
    request: SecretRequest,
    values: Readonly<Record<string, string>> | null,
  ) => Promise<boolean>;
  readonly report: (
    request: FeedbackRequest,
    answer: "send" | "send with conversation" | "decline",
  ) => Promise<boolean>;
  readonly guest: (request: GuestRequest, answer: "send" | "dismiss") => Promise<boolean>;
  readonly lookAtFiles: (request: GuestRequest) => void;
  /** What this thread may do without asking. */
  readonly permissions: () => { readonly words: string; readonly asks: boolean };
  /** For a request that only a newer program knows. */
  readonly browse: () => void;
  /** Why nothing can be answered now, such as a machine that is away. */
  readonly closed: () => string | null;
  readonly fail: (reason: string) => void;
  readonly redraw: () => void;
}

export interface Requests {
  readonly current: () => Asked | null;
  readonly update: (asked: ReadonlyArray<Asked>) => void;
  /** The answer to an approval that these letters stand for, `y` or `n`, if it can be given now. */
  readonly decisionFor: (letter: "y" | "n") => Decision | null;
  readonly answerWith: (letter: "y" | "n") => void;
  /** The one choice of a question or a plan that has this number, if a number answers it at once. */
  readonly numbered: (
    text: string,
  ) => { readonly label: string; readonly choose: () => void } | null;
  /** `active`: the keys are at the request. Otherwise it is drawn dim, because its keys do nothing. */
  readonly dock: (active: boolean, typing: boolean) => Dock | null;
  readonly key: (event: KeyEvent) => boolean;
  /** Where a secret is typed, while the keys are at the request. */
  readonly line: () => Pick<PageLine, "state" | "placeholder" | "change"> | null;
  readonly paste: (event: TerminalEvent) => boolean;
  /** `y a n`, for the hints. */
  readonly shortKeys: () => string;
  /** What Enter does while the keys are here, or null when it does nothing. */
  readonly enterWords: () => string | null;
  /** The question on the screen takes an answer in the person's own words. */
  readonly takesWords: () => boolean;
  readonly answerInWords: (text: string, files?: ReadonlyArray<Attachment>) => void;
  /** The question on the screen, for the files of its answer. */
  readonly question: () => { readonly request: Question["id"]; readonly id: string } | null;
  /** Between several questions, as `1 2` for the hints. */
  readonly steps: () => { readonly at: number; readonly of: number };
  readonly canDismiss: () => boolean;
  /** Closes the question on the screen without an answer, or says why that is not possible. */
  readonly dismiss: () => void;
  /** Why the question on the screen cannot be closed. null when it can, or when there is none. */
  readonly keepsOpen: () => string | null;
  /** It came just now, so Enter in the box cannot have been meant for it. */
  readonly isFresh: () => boolean;
  /** Tab was pressed: whoever goes to or from a request has seen it. */
  readonly noticed: () => void;
  /** Letters came that are no answer, so for a moment nothing answers. */
  readonly isLocked: () => boolean;
  /** Numbers switch answers on and off. */
  readonly isMultiple: () => boolean;
}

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
  let lockedUntil = 0;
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
  /** When the last letter was pressed, also one that did nothing. */
  let letterAt = -Infinity;
  /** The answer that was pressed and waits for the end of the word. */
  let pending: { readonly run: () => void; readonly key: string } | null = null;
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
    const mine = { key, run };
    pending = mine;
    if (index !== null) mark = index;
    host.later(WORD_MS, () => {
      if (pending === mine) flush();
    });
    host.redraw();
  };
  const lock = () => {
    pending = null;
    mark = null;
    lockedUntil = host.now() + LOCK_MS;
    host.later(LOCK_MS, host.redraw);
    host.redraw();
  };
  const restart = () => {
    mark = null;
    scroll.top = 0;
    scroll.choices = 0;
  };

  const choices = (): ReadonlyArray<Choice> => {
    const request = current();
    if (request !== null && isUnknown(request)) return UNKNOWN_CHOICES;
    if (request?.kind === "guest") return guestChoices(request, host.permissions());
    if (request?.kind === "approval")
      return request.decisions.map((decision) => ({
        key: letterOf(decision),
        label: decision.label,
        note: decision.warning ?? undefined,
        warning: decision.warning !== null,
      }));
    if (request?.kind === "plan")
      return [
        { key: "1", label: "Implement" },
        { key: "2", label: "Implement in a new thread" },
      ];
    if (request?.kind === "feedback")
      return [
        { key: "1", label: "Send to the T3 team", answer: "send" as const },
        ...(request.conversation === null
          ? []
          : [
              {
                key: "2",
                label: "Send with the conversation",
                note: "shows it first",
                answer: "send with conversation" as const,
              },
            ]),
        { key: "n", label: "Do not send", answer: "decline" as const },
      ];
    if (request?.kind === "secret")
      return request.fields.length < 2
        ? []
        : request.fields.map(({ label }, index) => ({
            key: "",
            label,
            note: fields.shown(index) || undefined,
          }));
    const now = asked();
    if (!now || request?.kind !== "question") return [];
    const chosen = answers[now.id]?.selected ?? [];
    return now.options.map(({ value, label, description }, index) => ({
      key: index < 9 ? String(index + 1) : "",
      label,
      note: description === "" || description === label ? undefined : description,
      ...(now.multiple && { chosen: chosen.includes(value) }),
    }));
  };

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
    if (now.required && !answered(now)) {
      host.fail(now.options.length > 0 ? "Choose an answer first." : "Type an answer first.");
      return;
    }
    if (step + 1 < request.questions.length) {
      goTo(step + 1);
      return;
    }
    const open = request.questions.findIndex((each) => each.required && !answered(each));
    if (open >= 0) {
      goTo(open);
      return;
    }
    const given = Object.fromEntries(
      request.questions.filter(answered).map(({ id }) => [id, answers[id]!]),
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
    if (event.key === "up" || event.key === "down")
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
    else if (answered(now) || !now.required) advance();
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
      if (request?.kind !== "question" || !now) return mark === null ? null : "choose";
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
      lockedUntil = 0;
      pending = null;
    },
    isLocked: () => host.now() < lockedUntil,
    dismiss,
    keepsOpen,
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
        // No word goes on like this, so the letter before it was an answer.
        flush();
        return false;
      }
      const request = current();
      if (request === null) return false;
      const isLetter =
        event.key === "space" || (event.text !== null && [...event.key].length === 1);
      const isDigit = /^\d$/u.test(event.key);
      const inWord = isLetter && host.now() - letterAt < WORD_MS;
      if (isLetter) letterAt = host.now();
      // Nobody has read it yet.
      if (host.now() < readyAt) return true;
      if (host.now() < lockedUntil) {
        lock();
        return true;
      }
      // One number after the other answers several questions. Anything else after an answer makes it a word.
      if (pending !== null && isDigit && /^\d$/u.test(pending.key)) flush();
      else if (inWord && !isDigit && event.key !== "space") {
        lock();
        return true;
      } else if (pending !== null) {
        if (event.key === "enter") {
          flush();
          return true;
        }
        if (isLetter) {
          lock();
          return true;
        }
        pending = null;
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
          pend("x", null, dismiss);
          return true;
      }
      const index = rows.findIndex(({ key }) => key !== "" && key === event.key);
      if (index < 0) {
        // `?` still shows the keys and `/` still finds. Any other letter begins a word, and a word must not answer.
        if (!isLetter || event.key === "?" || event.key === "/") return false;
        lock();
        return true;
      }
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
      if (asked()?.multiple) choose(index);
      else pend(event.key, index, () => choose(index));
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
        others: all.length - 1,
        step,
        choices: choices(),
        typed: asked() ? typedAs(answers[asked()!.id]) : "",
        mark: !focused ? null : request.kind === "secret" ? fields.at() : mark,
        focused,
        typing,
        sending: sending === request.id,
        closed: host.closed(),
        scroll,
        onChoose: (index) => {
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
