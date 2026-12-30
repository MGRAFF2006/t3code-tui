/** T3 names things by their numbers. A person knows them by what they are. */
const NUMBER = String.raw`(?:[\w-]+:)*(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24,})(?::[\w-]+)*`;
const QUOTED = `["'\`(]?${NUMBER}["'\`)]?`;
const FIRST = new RegExp(`^(thread|project|message|turn|run|request|plan) ${QUOTED}`, "iu");
const LATER = new RegExp(
  `\\b(?:the )?(thread|project|message|turn|run|request|plan) ${QUOTED}`,
  "giu",
);
const ALONE = new RegExp(`\\s*${QUOTED}`, "giu");

const nameOf = (word: string) => (word.toLowerCase() === "run" ? "turn" : word.toLowerCase());

/** `Thread 6493a10f-… has a queued message.` becomes `This thread has a queued message.` */
export const withoutNumbers = (text: string): string =>
  text
    .replace(FIRST, (_all, word: string) => `This ${nameOf(word)}`)
    .replace(LATER, (_all, word: string) => `the ${nameOf(word)}`)
    .replace(ALONE, "")
    .trimStart();
