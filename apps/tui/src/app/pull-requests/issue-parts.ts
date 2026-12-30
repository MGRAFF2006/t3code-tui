/** An issue as parts to read: state, description, what belongs to it, comments and what happened. */
import { bold, inked, paragraph, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { IssueDetails, IssueEntry, IssueState } from "../../client/areas/issues/types.ts";
import { block, row } from "../conversation/rows.ts";
import { age } from "../format.ts";
import { linkPiece, type Piece, saidLines, textBlock, threadPieces } from "./parts.ts";
import { type AboutRun, runPieces } from "./runs.ts";

type Comment = Extract<IssueEntry, { kind: "comment" }>;
type LinkedPull = IssueDetails["pullRequests"][number];
export type IssueAbout =
  | { readonly kind: "head" | "text" | "event" | "earlier" }
  | { readonly kind: "link"; readonly index: number }
  | { readonly kind: "run"; readonly run: AboutRun }
  | { readonly kind: "pull"; readonly pull: LinkedPull }
  | { readonly kind: "comment"; readonly comment: Comment };

const PULL_NOTES = { open: "open", closed: "closed", merged: "merged" } as const;

export function issuePieces(input: {
  readonly details: IssueDetails;
  readonly threads: IssueState["threads"];
  readonly runs: ReadonlyArray<AboutRun>;
  readonly now: number;
  readonly isOpen: (key: string) => boolean;
}): ReadonlyArray<Piece<IssueAbout>> {
  const { details, threads, runs, now, isOpen } = input;
  const { open, state, author, labels, assignees, can } = details;
  const facts = [
    assignees.length > 0 ? `Assigned to ${assignees.join(", ")}` : "Nobody is assigned",
    labels.length > 0 ? `Labels  ${labels.join(", ")}` : "",
    can.blocked ?? "",
  ].filter(Boolean);
  return [
    {
      about: { kind: "head" },
      part: {
        block: block("head", (width) => [
          ...paragraph(
            [
              open ? inked(state, "done", { bold: true }) : bold(state),
              quiet(`  ${author ?? "Somebody"} wrote it`),
            ],
            width,
            { right: [quiet(age(details.createdAt, now))] },
          ),
          ...facts.flatMap((words) => paragraph([quiet(words)], width)),
        ]),
      },
    },
    {
      about: { kind: "text" },
      part: { block: textBlock("text", details.text, details.reactions, isOpen("text")) },
    },
    ...details.pullRequests.map((pull, index) =>
      linkPiece<IssueAbout>(
        `pull:${pull.url}`,
        icon("changed"),
        `Pull request #${pull.number}`,
        pull.title,
        `${pull.closesIssue && pull.state === "open" ? "closes this, " : ""}${PULL_NOTES[pull.state]}`,
        { kind: "pull", pull },
        index > 0,
      ),
    ),
    ...threadPieces(threads, (index): IssueAbout => ({ kind: "link", index })).map((piece) => ({
      ...piece,
      part: { ...piece.part, tight: piece.part.tight === true || details.pullRequests.length > 0 },
    })),
    ...runPieces(runs, now, (run): IssueAbout => ({ kind: "run", run })).map((piece) =>
      threads.length + details.pullRequests.length > 0
        ? { ...piece, part: { ...piece.part, tight: true } }
        : piece,
    ),
    ...(details.hasEarlier
      ? [
          {
            about: { kind: "earlier" as const },
            part: {
              block: block("earlier", () => [row(icon("closed"), [quiet("Earlier comments")])]),
            },
          },
        ]
      : []),
    ...details.entries.map((entry, index): Piece<IssueAbout> =>
      entry.kind === "comment"
        ? {
            about: { kind: "comment", comment: entry },
            part: {
              stop: true,
              block: block(`entry:${entry.id}`, (width) =>
                saidLines(
                  { ...entry, ...(entry.internal && { what: [inked("  internal", "woke")] }) },
                  width,
                  now,
                  undefined,
                  isOpen(entry.id),
                ),
              ),
            },
          }
        : {
            about: { kind: "event" },
            part: {
              // What happened one after the other stands together.
              tight: details.entries[index - 1]?.kind === "event",
              block: block(`entry:${entry.id}`, (width) =>
                paragraph([quiet(`${entry.author ?? "Somebody"} ${entry.text}`)], width, {
                  right: [quiet(age(entry.at, now))],
                }),
              ),
            },
          },
    ),
  ];
}
