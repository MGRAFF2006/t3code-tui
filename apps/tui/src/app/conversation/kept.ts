/**
 * What was already done with a request outlives a look at another thread, the end of the program and its death: chosen
 * and typed answers, the place in a form, and that the text in the box is an answer and no message.
 */
import {
  type HalfAnswered,
  readHalf,
  withHalf,
  withWords,
} from "../../client/areas/asks/half-answered.ts";
import type { Draft, ThreadHandle } from "../../client/types.ts";
import type { Box } from "./box.ts";
import type { Asked } from "./request-types.ts";
import type { Desk } from "./types.ts";

type Named = Pick<Asked, "id"> & { readonly createdAt?: number };
const NOTHING = { step: 0, answers: {}, words: false };

export interface KeptAnswers {
  readonly of: (request: Named) => Omit<HalfAnswered, "by">;
  readonly keep: (request: Named, what: Partial<Omit<HalfAnswered, "by">>) => void;
  /** The text in the box was begun at this request. null: at none, so it is a message. */
  readonly typedAt: (request: Named | null) => void;
  /** It was begun at another request than this one. */
  readonly isOfAnother: (request: Named | null) => boolean;
  /** It was answered here. */
  readonly drop: (request: Named) => void;
}

export function createKept(box: Draft): KeptAnswers {
  const nameOf = ({ id, createdAt }: Named) => `${id}:${createdAt ?? ""}`;
  const of = (request: Named) =>
    readHalf(box.get()).find(({ by }) => by === nameOf(request)) ?? NOTHING;
  const keep: KeptAnswers["keep"] = (request, what) =>
    box.set(withHalf(box.get(), { ...of(request), ...what, by: nameOf(request) }));
  return {
    of,
    keep,
    typedAt: (request) => {
      const next = withWords(box.get(), request && nameOf(request));
      if (next !== box.get()) box.set(next);
    },
    isOfAnother: (request) =>
      readHalf(box.get()).some(({ by, words }) => words && by !== (request && nameOf(request))),
    drop: (request) => keep(request, NOTHING),
  };
}

/** The list says that something waits here, but the thread has not brought it. */
export const isStillComing = ({ requests, row }: Pick<Desk, "requests" | "row">) =>
  requests.current() === null && ["approval", "input"].includes(row()?.status ?? "");

/**
 * Files belong to the answer that is being written. So its words and files have a box of their own, beside the draft.
 * Begins one, or with `left` goes on with one that was left for later.
 */
export function openFileAnswer(
  desk: Pick<Desk, "box" | "requests" | "begunBefore">,
  handleOf: (request: { readonly id: string }) => ThreadHandle,
  which: "new" | "left",
): boolean {
  const { box, requests, begunBefore } = desk;
  const question = requests.question();
  if (box.mode() !== null || question === null || !requests.takesWords() || begunBefore())
    return false;
  const { request, id, isAnswered } = question;
  const draft = handleOf({ id: request }).answerBox(request, id);
  if (which === "new") draft.set(box.text());
  else if (isAnswered || (draft.get() === "" && draft.attachments.get().length === 0)) return false;
  box.enter({
    kind: "answer",
    key: `${request}:${id}`,
    text: draft.get(),
    files: { own: [], draft },
  });
  return true;
}

/** Leaves it for later, without the files that were taken out of it. */
export function leaveFileAnswer(box: Box): void {
  const shown = new Set(box.files().map(({ id }) => id));
  const draft = box.mode()?.files?.draft;
  for (const { id } of draft?.attachments.get() ?? []) if (!shown.has(id)) draft?.detach(id);
  box.leave("keep");
}
