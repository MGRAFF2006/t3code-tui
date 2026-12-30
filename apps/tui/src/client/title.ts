/** A title made from a message can hold a Markdown link. A person reads only its words, also when T3 cut it in the middle. */
const LINK =
  /(?<![\p{L}\p{N}_])!?\[([^\]\n]+)\]\((?=[^)\s]*[/:#.])(?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?(?:\)|$)/gu;

export const readableTitle = (title: string): string =>
  title.includes("](") ? title.replace(LINK, "$1") : title;
