/** A title made from a message can hold a Markdown link. A person reads only its words, also when T3 cut it in the middle. */
const LINK =
  /(?<![\p{L}\p{N}_])!?\[([^\]\n]+)\]\((?=[^)\s]*[/:#.])(?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?(?:\)|$)/gu;

/** One made from comments on lines begins with their tag, whole or cut off. */
const COMMENT = /<review_comment\b[^>]*(?:>|$)/u;
function withoutComment(title: string): string {
  const [tag] = COMMENT.exec(title) ?? [];
  if (tag === undefined) return title;
  const words = title
    .replace(COMMENT, " ")
    .replace(/```[\s\S]*|<\/?review_comment[\s\S]*/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  const path = /\bfilePath="([^"]+)"/u.exec(tag)?.[1];
  if (words !== "") return words;
  return path === undefined ? "Comments on changes" : `Comment on ${path.split("/").at(-1)}`;
}

export const readableTitle = (title: string): string => {
  const words = title.includes("<review_comment") ? withoutComment(title) : title;
  return words.includes("](") ? words.replace(LINK, "$1") : words;
};
