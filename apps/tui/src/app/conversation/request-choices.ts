/** The answers a request offers, with their keys. */
import { guestChoices, isUnknown, UNKNOWN_CHOICES } from "./guest.ts";
import type { Asked, Choice, Decision, Question, RequestHost } from "./request-types.ts";

/** `y` once, `a` this session, `p` this project, `n` decline, whatever order the provider sends. */
export function letterOf({ id, project }: Decision): string {
  if (project) return "p";
  if (id === "accept") return "y";
  if (id === "acceptForSession") return "a";
  return id === "decline" ? "n" : "";
}

export function choicesOf(
  request: Asked | null,
  about: {
    readonly question: Question["questions"][number] | undefined;
    readonly chosen: ReadonlyArray<string>;
    readonly permissions: RequestHost["permissions"];
    readonly offer: RequestHost["offer"]["choices"];
    readonly shown: (field: number) => string;
  },
): ReadonlyArray<Choice> {
  if (request !== null && isUnknown(request)) return UNKNOWN_CHOICES;
  if (request?.kind === "offer") return about.offer(request.offer);
  if (request?.kind === "guest") return guestChoices(request, about.permissions());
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
          note: about.shown(index) || undefined,
        }));
  const { question: now, chosen } = about;
  if (!now || request?.kind !== "question") return [];
  return now.options.map(({ value, label, description }, index) => ({
    key: index < 9 ? String(index + 1) : "",
    label,
    note: description === "" || description === label ? undefined : description,
    ...(now.multiple && { chosen: chosen.includes(value) }),
  }));
}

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
export const aboutTo = (request: Asked, step: number, { key, label }: Choice) => {
  if (request.kind !== "question") return ABOUT_TO[`${request.kind}:${key}`] ?? `Now: ${label}`;
  // The last of several still waits for Enter, so that all answers can be looked over.
  const isLast = request.questions.length > 1 && step + 1 === request.questions.length;
  return `${isLast ? "Chooses" : "Answers"}: ${label}`;
};
