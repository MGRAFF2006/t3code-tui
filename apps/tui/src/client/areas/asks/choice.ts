/** How many answers of a question may be chosen, in words. Without imports of T3's packages: the interface asks here, too. */
import type { Answer, Request } from "../../types.ts";

type Asked = Extract<Request, { kind: "question" }>["questions"][number];

/** "Choose 2 or 3" and the like. null where any number will do. */
export function choiceRule({ multiple, least = 1, most }: Asked): string | null {
  if (!multiple || (least <= 1 && most === undefined)) return null;
  if (most === undefined) return `Choose at least ${least}`;
  if (least >= most) return `Choose exactly ${most}`;
  if (least <= 1) return `Choose ${most} at most`;
  return `Choose ${least} ${most - least === 1 ? "or" : "to"} ${most}`;
}

/** Why T3 would not take these answers for their number. Nothing chosen is no wrong number: `required` is about that. */
export function wrongChoice(
  questions: ReadonlyArray<Asked>,
  answers: Readonly<Record<string, Answer>>,
): string | null {
  for (const question of questions) {
    const given = answers[question.id];
    const chosen = given && given.text.trim() === "" ? given.selected.length : 0;
    const { least = 1, most = Infinity } = question;
    if (question.multiple && chosen > 0 && (chosen < least || chosen > most)) {
      const about = questions.length > 1 ? ` for "${question.header || question.text}"` : "";
      return `${choiceRule(question)}${about}.`;
    }
  }
  return null;
}
