/** Pull requests as rows of the list, and what their symbols mean. */
import type { Row } from "../../ui/blocks/list.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import type { Ink, Span } from "../../ui/types.ts";
import type { PullRequestRow, PullRequestSearch } from "../../client/areas/pulls/types.ts";
import { age } from "../format.ts";

type State = Pick<
  PullRequestRow,
  "state" | "draft" | "checks" | "review" | "conflicts" | "forYou" | "mine" | "base"
>;
interface Meaning {
  readonly symbol: SymbolName | null;
  readonly tone: Row["tone"];
  readonly words: string;
  readonly ink: Ink | null;
}

/** Why it has its symbol. What a person has to do comes before what only takes time. */
export function meaningOf(pull: State): Meaning {
  const problems = [
    pull.checks === "failing" ? "a check failed" : "",
    pull.conflicts ? `it conflicts with ${pull.base}` : "",
  ].filter(Boolean);
  const [first, ...others] = problems;
  if (pull.state === "merged") return { symbol: "done", tone: "quiet", words: "Merged", ink: null };
  if (pull.state === "closed") return { symbol: null, tone: "quiet", words: "Closed", ink: null };
  if (pull.draft)
    return {
      symbol: "draft",
      tone: "quiet",
      words: ["Draft", ...problems].join(", "),
      ink: null,
    };
  if (pull.forYou)
    return { symbol: "approval", tone: "loud", words: "Waits for your review", ink: "needs" };
  if (first !== undefined)
    return {
      symbol: "failed",
      tone: pull.mine ? "loud" : "normal",
      words: [first.charAt(0).toUpperCase() + first.slice(1), ...others].join(", "),
      ink: "failed",
    };
  if (pull.review === "changes-requested")
    return {
      symbol: pull.mine ? "input" : "waiting",
      tone: pull.mine ? "loud" : "quiet",
      words: "Changes were requested",
      ink: pull.mine ? "needs" : null,
    };
  if (pull.checks === "pending")
    return { symbol: "working", tone: "quiet", words: "Checks are running", ink: "working" };
  if (pull.review === "review-required")
    return { symbol: "waiting", tone: "quiet", words: "Waits for a review", ink: null };
  return {
    symbol: "done",
    tone: pull.mine ? "loud" : "normal",
    words: pull.review === "approved" ? "Approved, ready to merge" : "Ready to merge",
    ink: "done",
  };
}

/** Project, number, age. */
export const PULL_COLUMNS = [{ width: 16 }, {}, {}];

export function pullItem(pull: PullRequestRow, now: number): Row {
  const { symbol, tone } = meaningOf(pull);
  return {
    kind: "row",
    key: pull.key,
    icon: symbol === null ? null : icon(symbol, pull.state === "merged" ? QUIET : undefined),
    title: pull.title,
    tone,
    columns: [
      quiet(pull.projectTitle),
      quiet(`#${pull.ref.number}`),
      quiet(age(pull.updatedAt, now)),
    ],
    ...(pull.forYou && pull.state === "open" && !pull.draft && { calls: true }),
  };
}

export function aboutPull(pull: PullRequestRow): ReadonlyArray<Span> {
  const { words, ink } = meaningOf(pull);
  const labels = pull.labels.length > 0 ? `   ${pull.labels.join(", ")}` : "";
  return [
    ink === null ? { text: words } : inked(words, ink),
    quiet(`   ${pull.author ?? "Somebody"}, branch ${pull.branch}${labels}`),
  ];
}

const search = (
  state: PullRequestSearch["state"],
  involvement: PullRequestSearch["involvement"] = "all",
): PullRequestSearch => ({ state, involvement, query: "", sort: "updated" });

const ORDERS: ReadonlyArray<{ readonly sort: PullRequestSearch["sort"]; readonly name: string }> = [
  { sort: "updated", name: "Last changed first" },
  { sort: "newest", name: "Newest first, not last changed" },
  { sort: "oldest", name: "Oldest first" },
];

export const PULL_VIEWS = {
  id: "pulls",
  title: "Which pull requests",
  fixed: [
    { name: "Open", search: search("open") },
    { name: "Waiting for your review", search: search("open", "reviewing") },
    { name: "Yours", search: search("open", "authored") },
    { name: "Merged", search: search("merged") },
    { name: "Closed without merging", search: search("closed") },
    { name: "All", search: search("all") },
  ],
  switches: (now: PullRequestSearch) =>
    ORDERS.filter(({ sort }) => sort !== now.sort).map(({ sort, name }) => ({
      name,
      search: { ...now, sort },
    })),
};
const INVOLVED = { all: "", reviewing: ", for your review", authored: ", yours" } as const;
export const pullSearchWords = ({ state, involvement, sort }: PullRequestSearch) =>
  `${state === "all" ? "open and done" : state}${INVOLVED[involvement]}${sort === "updated" ? "" : `, ${sort} first`}`;
