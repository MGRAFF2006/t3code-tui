/** Issues as rows of the list. */
import type { Row } from "../../ui/blocks/list.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import type { IssueRow, IssueSearch } from "../../client/areas/issues/types.ts";
import { age, count } from "../format.ts";

/** Labels, project, number, age. */
export const ISSUE_COLUMNS = [{ width: 18 }, { width: 16 }, {}, {}];

export const issueItem = (issue: IssueRow, now: number): Row => ({
  kind: "row",
  key: issue.key,
  icon: issue.open
    ? icon(issue.assignees.length > 0 ? "working" : "waiting", QUIET)
    : icon("done", QUIET),
  title: issue.title,
  tone: issue.open ? "normal" : "quiet",
  columns: [
    quiet(issue.labels.join(", ")),
    quiet(issue.projectTitle),
    quiet(issue.number),
    quiet(age(issue.updatedAt, now)),
  ],
});

export function aboutIssue(issue: IssueRow): ReadonlyArray<Span> {
  const { open, state, assignees, author, comments } = issue;
  return [
    open ? inked(state, "done") : { text: state },
    quiet(
      [
        assignees.length > 0 ? `   assigned to ${assignees.join(", ")}` : "   nobody is assigned",
        author === null ? "" : `, written by ${author}`,
        comments > 0 ? `, ${count(comments, "comment")}` : "",
      ].join(""),
    ),
  ];
}

const search = (
  state: IssueSearch["state"],
  involvement: IssueSearch["involvement"] = "all",
): IssueSearch => ({ state, involvement, query: "", sort: "updated" });

export const ISSUE_VIEWS = {
  id: "issues",
  title: "Which issues",
  fixed: [
    { name: "Open", search: search("open") },
    { name: "Assigned to you", search: search("open", "assigned") },
    { name: "Written by you", search: search("open", "authored") },
    { name: "You are mentioned", search: search("open", "mentioned") },
    { name: "Closed", search: search("closed") },
    { name: "All", search: search("all") },
  ],
  switches: (now: IssueSearch) => [
    now.sort === "updated"
      ? { name: "Newest first, not last changed", search: { ...now, sort: "created" as const } }
      : { name: "Last changed first", search: { ...now, sort: "updated" as const } },
  ],
};
const INVOLVED = {
  all: "",
  assigned: ", assigned to you",
  authored: ", written by you",
  mentioned: ", you are mentioned",
} as const;
export const issueSearchWords = ({ state, involvement, sort }: IssueSearch) =>
  `${state === "all" ? "open and closed" : state}${INVOLVED[involvement]}${sort === "created" ? ", newest first" : ""}`;
