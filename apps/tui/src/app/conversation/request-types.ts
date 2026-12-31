/** What a request is to the page, what it can do with one, and what answers it. */
import type { PlanId } from "@t3tools/contracts/baseSchemas";
import type { FeedbackRequest, SecretRequest } from "../../client/areas/asks/types.ts";
import type { Offer } from "../../client/areas/links/types.ts";
import type { GuestRequest } from "../../client/areas/guests/types.ts";
import type { Answer, Attachment, Request } from "../../client/types.ts";
import type { KeyEvent, TerminalEvent } from "../../term/types.ts";
import type { Block } from "../../ui/types.ts";
import type { Dock, PageLine } from "../types.ts";
import type { KeptAnswers } from "./kept.ts";

export type Approval = Extract<Request, { kind: "approval" }>;
export type Question = Extract<Request, { kind: "question" }>;
export type Decision = Approval["decisions"][number];
export interface PlanReady {
  readonly kind: "plan";
  readonly id: string;
  readonly planId: PlanId;
  readonly title: string;
}
/** An agent wants something between two machines. */
export interface AskedOffer {
  readonly kind: "offer";
  readonly id: string;
  readonly offer: Offer;
}
export type Asked = Request | PlanReady | GuestRequest | AskedOffer;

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
  /** What was already answered of it, kept until it is sent. */
  readonly kept: KeptAnswers;
  readonly implement: (plan: PlanReady, where: "here" | "new thread") => Promise<boolean>;
  /** What the edit would change, null when T3 does not know. */
  readonly change: (request: Asked) => Block | "loading" | null;
  /** The subagent that asks. null for the thread itself. */
  readonly from: (request: Asked) => string | null;
  readonly secret: (
    request: SecretRequest,
    values: Readonly<Record<string, string>> | null,
  ) => Promise<boolean>;
  /** One value can come from where the machine reads secrets. */
  readonly fromSource: {
    readonly possible: (request: SecretRequest) => boolean;
    readonly ask: (request: SecretRequest) => void;
  };
  readonly report: (
    request: FeedbackRequest,
    answer: "send" | "send with conversation" | "decline",
  ) => Promise<boolean>;
  readonly guest: (request: GuestRequest, answer: "send" | "dismiss") => Promise<boolean>;
  readonly offer: {
    readonly choices: (offer: Offer) => ReadonlyArray<Choice>;
    readonly title: (offer: Offer) => string;
    readonly answer: (offer: Offer, accepts: boolean) => void;
  };
  readonly lookAtFiles: (request: GuestRequest) => void;
  /** What this thread may do without asking. */
  readonly permissions: () => { readonly words: string; readonly asks: boolean };
  /** For a request that only a newer program knows. */
  readonly browse: () => void;
  /** Why nothing can be answered now, such as a machine that is away. */
  readonly closed: () => string | null;
  readonly fail: (reason: string) => void;
  /** Broadcast mode: the screen shows dots for parts of what is asked. */
  readonly isHiding: () => boolean;
  readonly redraw: () => void;
  /** Letters that are no answer: they and what follows belong to the box. */
  readonly write: (text: string) => void;
}

export interface Requests {
  readonly current: () => Asked | null;
  readonly update: (asked: ReadonlyArray<Asked>) => void;
  /** Goes on where an ended window stopped, unless something was answered here. */
  readonly takeOver: () => void;
  /** The answer to an approval that these letters stand for, `y` or `n`, if it can be given now. */
  readonly decisionFor: (letter: "y" | "n") => Decision | null;
  readonly answerWith: (letter: "y" | "n") => void;
  /** Why nothing can be answered now, or null. */
  readonly refusal: () => string | null;
  /** The choice whose key this is, typed alone into the box. Enter there does what the list says of it. */
  readonly offered: (
    text: string,
  ) => { readonly label: string; readonly choose: () => void } | null;
  /** Enter in the empty box: leaves this question of several without an answer. null where it needs one. */
  readonly skip: () => (() => void) | null;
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
  readonly question: () => {
    readonly request: Question["id"];
    readonly id: string;
    readonly isAnswered: boolean;
  } | null;
  /** Between several questions, as `1 2` for the hints. */
  readonly steps: () => { readonly at: number; readonly of: number };
  readonly canDismiss: () => boolean;
  /** `^O` takes the secret from a source of the machine. */
  readonly canComeFromSource: () => boolean;
  /** Whether the letters of the secret in the field can be read. null when it is none. */
  readonly revealed: () => boolean | null;
  /** Closes the question on the screen without an answer, or says why that is not possible. */
  readonly dismiss: () => void;
  /** Why the question on the screen cannot be closed. null when it can, or when there is none. */
  readonly keepsOpen: () => string | null;
  /** It came just now, so Enter in the box cannot have been meant for it. */
  readonly justAsked: () => boolean;
  /** Tab was pressed: whoever goes to or from a request has seen it. */
  readonly noticed: () => void;
  /** Numbers switch answers on and off. */
  readonly isMultiple: () => boolean;
}
