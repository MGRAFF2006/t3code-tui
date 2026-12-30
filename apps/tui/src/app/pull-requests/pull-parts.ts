/** A pull request as parts to read: state, description, checks, commits, changes, discussion. */
import { bold, INDENT, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { ReviewGuideState } from "../../client/areas/guide/types.ts";
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import { shortenPath } from "../../ui/text/diff.ts";
import { spansWidth } from "../../ui/text/wrap.ts";
import type { Ink, Line, Span } from "../../ui/types.ts";
import type {
  Check,
  Discussed,
  PullRequestDetails,
  PullRequestState,
  Remark,
} from "../../client/areas/pulls/types.ts";
import { block, plusMinus, row } from "../conversation/rows.ts";
import { age, count } from "../format.ts";
import { checkNote, checksSummary, checkSymbol, namesOf, sortChecks } from "./checks.ts";
import { foldLine, type Piece, saidLines, textBlock, threadPieces } from "./parts.ts";
import { type AboutRun, runPieces } from "./runs.ts";

export type DiscussedThread = Extract<Discussed, { kind: "thread" }>;
export type PullAbout =
  | { readonly kind: "head" | "changes" | "cut" | "guide" }
  /** What opens and closes. */
  | { readonly kind: "fold"; readonly key: string }
  | { readonly kind: "text" }
  | { readonly kind: "check"; readonly check: Check }
  | { readonly kind: "commit"; readonly sha: string; readonly subject: string }
  | { readonly kind: "link"; readonly index: number }
  | { readonly kind: "run"; readonly run: AboutRun }
  | { readonly kind: "layer"; readonly number: number }
  | { readonly kind: "remark"; readonly remark: Remark }
  | { readonly kind: "thread"; readonly thread: DiscussedThread };

export interface PullParts {
  readonly details: PullRequestDetails;
  readonly threads: PullRequestState["threads"];
  readonly guide: ReviewGuideState;
  readonly runs: ReadonlyArray<AboutRun>;
  readonly number: number;
  readonly stack: PullRequestState["stack"];
  readonly now: number;
  readonly isOpen: (key: string, otherwise: boolean) => boolean;
}

const VERDICTS: Readonly<Record<string, readonly [words: string, ink: Ink | null]>> = {
  approve: ["approved it", "done"],
  approved: ["approved it", "done"],
  "request-changes": ["asks for changes", "needs"],
  "changes-requested": ["asks for changes", "needs"],
  dismissed: ["had a review that no longer counts", null],
};
/** Every forge writes them its own way: `CHANGES_REQUESTED`, `changes-requested`. */
const verdictOf = (verdict: string | null) =>
  VERDICTS[(verdict ?? "").trim().toLowerCase().replaceAll("_", "-")] ?? null;

export function stateOf({ state, draft }: Pick<PullRequestDetails, "state" | "draft">): Span {
  if (state === "merged") return inked("Merged", "done", { bold: true });
  if (state === "closed") return bold("Closed");
  return draft ? bold("Draft") : inked("Open", "done", { bold: true });
}

/** What stands in the way of the merge, or helps it. */
function facts(details: PullRequestDetails): ReadonlyArray<readonly [Span, ReadonlyArray<Span>]> {
  const { state, base, mergeable, behind, review, autoMerge, reviewers, labels } = details;
  const isOpen = state === "open";
  const none: Span = { text: " " };
  const waiting = reviewers.length > 0 ? `, asked: ${reviewers.join(", ")}` : "";
  return [
    ...(isOpen && mergeable === "conflicting"
      ? [[icon("failed"), [inked(`Conflicts with ${base}`, "failed")]] as const]
      : []),
    ...(isOpen && behind !== null && behind > 0
      ? [[none, [quiet(`${count(behind, "commit")} behind ${base}`)]] as const]
      : []),
    ...(isOpen && review === "changes-requested"
      ? [[icon("input"), [{ text: "Changes were requested" }, quiet(waiting)]] as const]
      : isOpen && review === "approved"
        ? [[icon("done"), [{ text: "Approved" }, quiet(waiting)]] as const]
        : isOpen && (review === "review-required" || reviewers.length > 0)
          ? [[icon("waiting"), [quiet(`Waits for a review${waiting}`)]] as const]
          : []),
    ...(isOpen && autoMerge
      ? [[icon("woke"), [quiet("Merges by itself once everything passed")]] as const]
      : []),
    ...(labels.length > 0 ? [[none, [quiet(`Labels  ${labels.join(", ")}`)]] as const] : []),
  ];
}

function checkPieces({ details, isOpen }: PullParts): ReadonlyArray<Piece<PullAbout>> {
  const { checks } = details;
  if (checks.length === 0) return [];
  const { loud, fine } = sortChecks(checks);
  const open = isOpen("checks", loud.length > 0);
  const single = (check: Check, index: number): Piece<PullAbout> => ({
    about: { kind: "check", check },
    part: {
      tight: true,
      block: block(`check:${index}:${check.name}`, (width) => {
        const note = checkNote(check);
        const name = shorten(check.name, width - INDENT - 4);
        const room = width - INDENT - 7 - name.length;
        return [
          {
            ...row(null, [
              checkSymbol(check),
              { text: ` ${name}` },
              quiet(note === "" || room < 8 ? "" : `   ${shorten(note, room)}`),
            ]),
            gutter: INDENT + 2,
          },
        ];
      }),
    },
  });
  // A single one behind a line of its own would only hide its name.
  const together = loud.length > 0 && fine.length > 1 && !isOpen("fine", false);
  return [
    {
      about: { kind: "fold", key: "checks" },
      part: { stop: true, block: block("checks", () => [foldLine(open, checksSummary(checks))]) },
    },
    ...(open ? loud.map(single) : []),
    ...(!open
      ? []
      : together
        ? [
            {
              about: { kind: "fold" as const, key: "fine" },
              part: {
                tight: true,
                block: block("fine", (width) => {
                  const names = fine.map(({ name }) => name);
                  return [
                    row(null, [icon("done"), { text: ` ${namesOf(names, width - INDENT - 6)}` }]),
                  ];
                }),
              },
            },
          ]
        : fine.map((check, index) => single(check, loud.length + index))),
  ];
}

function commitPieces({ details, now, isOpen }: PullParts): ReadonlyArray<Piece<PullAbout>> {
  const { commits } = details;
  if (commits.length === 0) return [];
  const open = isOpen("commits", false);
  return [
    {
      about: { kind: "fold", key: "commits" },
      part: {
        block: block("commits", () => [foldLine(open, [quiet(count(commits.length, "commit"))])]),
      },
    },
    ...(open
      ? commits.map(({ sha, subject, at }): Piece<PullAbout> => ({
          about: { kind: "commit", sha, subject },
          part: {
            tight: true,
            block: block(`commit:${sha}`, (width) => [
              row(
                null,
                [
                  quiet(`${sha.slice(0, 7)}  `),
                  { text: shorten(subject, Math.max(8, width - 20)) },
                ],
                [quiet(age(at, now))],
              ),
            ]),
          },
        }))
      : []),
  ];
}

const placeOf = ({ path, line }: DiscussedThread, room: number): string => {
  if (path === null) return "";
  const end = line === null ? "" : `, line ${line}`;
  return `${shortenPath(path, Math.max(12, room - end.length))}${end}`;
};

export const threadKey = ({ id }: DiscussedThread) => `discussed:${id}`;

/** A conversation about a line. Shared with the review, where the place is known already. */
export function threadLines(
  thread: DiscussedThread,
  width: number,
  now: number,
  options: { readonly open: boolean; readonly place: boolean; readonly indent?: number },
): ReadonlyArray<Line> {
  const { indent } = options;
  const [first, ...replies] = thread.remarks;
  const all = replies.length + thread.hidden;
  const author = first?.author ?? "Somebody";
  const where = options.place ? placeOf(thread, width - author.length - 14) : "";
  const tags = [
    where,
    thread.outdated ? "outdated" : "",
    thread.resolved && !options.open ? "resolved" : "",
  ]
    .filter(Boolean)
    .join(", ");
  if (thread.resolved && !options.open)
    return [foldLine(false, [quiet(`${author}  ${tags}`)], [quiet(age(thread.at, now))], indent)];
  if (!first) return [foldLine(false, [quiet(`A discussion, ${tags}`)], [], indent)];
  const state = thread.resolved ? "resolved" : "open";
  const words =
    all === 0 ? (thread.resolved ? "Resolved" : "") : `${count(all, "reply", "replies")}, ${state}`;
  const under = (indent ?? INDENT) + 2;
  const margin = " ".repeat(under - 2);
  return [
    ...saidLines(
      { ...first, ...(tags !== "" && { what: [quiet(`  ${tags}`)] }) },
      width,
      now,
      indent,
      options.open,
    ),
    ...(words === ""
      ? []
      : [
          {
            spans: [
              { text: margin },
              all > 0 ? icon(options.open ? "open" : "closed") : { text: " " },
              quiet(` ${words}`),
            ],
            gutter: under,
          },
        ]),
    ...(options.open ? replies.flatMap((reply) => saidLines(reply, width, now, under)) : []),
    ...(options.open && thread.hidden > 0
      ? [
          {
            spans: [
              { text: `${margin}  ` },
              quiet(`${count(thread.hidden, "more reply", "more replies")} in the browser`),
            ],
            gutter: under,
          },
        ]
      : []),
  ];
}

function discussionPieces({ details, now, isOpen }: PullParts): ReadonlyArray<Piece<PullAbout>> {
  // Forges list a comment on a line twice: by itself and in its discussion.
  const inThreads = new Set(
    details.discussion.flatMap((each) =>
      each.kind === "thread" ? each.remarks.map(({ id }) => id) : [],
    ),
  );
  const pieces = details.discussion.flatMap((each): ReadonlyArray<Piece<PullAbout>> => {
    if (each.kind !== "thread" && inThreads.has(each.id)) return [];
    if (each.kind === "thread") {
      const key = threadKey(each);
      const open = isOpen(key, false);
      return [
        {
          about: { kind: "thread", thread: each },
          part: {
            stop: true,
            block: block(key, (width) => threadLines(each, width, now, { open, place: true })),
          },
        },
      ];
    }
    const [words, ink] =
      each.kind === "review"
        ? (verdictOf(each.verdict) ?? ["reviewed it", null])
        : (["", null] as const);
    // The forge has an empty review for every comment on a line. Those comments are there themselves.
    if (each.kind === "review" && each.text.trim() === "" && words === "reviewed it") return [];
    const what = ink === null ? quiet(`  ${words}`) : inked(`  ${words}`, ink);
    return [
      {
        about: { kind: "remark", remark: each },
        part: {
          stop: true,
          block: block(`discussed:${each.id}`, (width) =>
            saidLines(
              { ...each, ...(words !== "" && { what: [what] }) },
              width,
              now,
              undefined,
              isOpen(each.id, false),
            ),
          ),
        },
      },
    ];
  });
  return details.discussionCut
    ? [
        ...pieces,
        {
          about: { kind: "cut" },
          part: {
            block: block("cut", (width) =>
              paragraph("There is more of this discussion in the browser, with b.", width, {
                style: QUIET,
              }),
            ),
          },
        },
      ]
    : pieces;
}

/** The pull requests it builds on and those that build on it, the lowest first. */
function stackPieces({ stack, number }: PullParts): ReadonlyArray<Piece<PullAbout>> {
  if (stack === null || stack.layers.length < 2) return [];
  return stack.layers.map((layer, index) => ({
    about: { kind: "layer", number: layer.number },
    part: {
      tight: index > 0,
      block: block(`layer:${layer.number}`, (width) => {
        const isThis = layer.number === number;
        const state = layer.draft && layer.state === "open" ? "draft" : layer.state;
        const right = [quiet(isThis ? "this one" : state)];
        const name = `${index === 0 ? "Stack" : "     "}  `;
        const at = `#${layer.number}  `;
        const room = width - INDENT - name.length - at.length - 2 - spansWidth(right);
        const title = shorten(layer.title ?? "", Math.max(8, room));
        return [row(null, [quiet(`${name}${at}`), isThis ? bold(title) : { text: title }], right)];
      }),
    },
  }));
}

/** One row: the guide there is, the one that is written, or why the last try gave none. */
function guidePieces({ guide: state, now }: PullParts): ReadonlyArray<Piece<PullAbout>> {
  const { guide, writingSince, failed } = state;
  const [words, note] =
    writingSince !== null
      ? ["An agent writes a review guide", age(writingSince, now)]
      : guide
        ? [
            `Review guide, ${count(guide.stops.length, "stop")}`,
            guide.stale ? "from before the last push" : "",
          ]
        : failed !== null
          ? [`No review guide: ${failed}`, ""]
          : ["", ""];
  if (words === "") return [];
  return [
    {
      about: { kind: "guide" },
      part: {
        tight: true,
        block: block("guide", (width) => {
          const right = note !== "" && width >= 56 ? [quiet(note)] : [];
          const room = width - INDENT - 2 - spansWidth(right);
          return [row(icon("plan", { ink: "quiet" }), [{ text: shorten(words, room) }], right)];
        }),
      },
    },
  ];
}

export function pullPieces(input: PullParts): ReadonlyArray<Piece<PullAbout>> {
  const { details, threads, now, isOpen } = input;
  const { author, branch, base, files, additions, deletions } = details;
  const name = author ?? "Somebody";
  // Who merged it is not known here, only who wrote it.
  const words =
    details.state === "merged"
      ? `by ${name}, ${branch} into ${base}`
      : `${name} wants to merge ${branch} into ${base}`;
  const lines = facts(details);
  return [
    {
      about: { kind: "head" },
      part: {
        block: block("head", (width) => [
          ...paragraph([stateOf(details), quiet(`  ${words}`)], width, {
            right: [quiet(age(details.createdAt, now))],
          }),
          ...lines.flatMap(([symbol, words]) => paragraph(words, width, { symbol })),
        ]),
      },
    },
    {
      about: { kind: "text" },
      part: { block: textBlock("text", details.text, details.reactions, isOpen("text", false)) },
    },
    ...checkPieces(input),
    ...commitPieces(input),
    {
      about: { kind: "changes" },
      part: {
        tight: details.commits.length > 0,
        block: block("changes", (width) => {
          const changed = [
            { text: `Changed ${count(files, "file")}  ` },
            ...plusMinus(additions, deletions),
          ];
          const right = spansWidth(changed) + 14 < width ? [quiet("^D diff")] : undefined;
          return [row(icon("changed"), changed, right)];
        }),
      },
    },
    ...guidePieces(input),
    ...stackPieces(input),
    ...threadPieces(threads, (index): PullAbout => ({ kind: "link", index })),
    ...runPieces(input.runs, now, (run): PullAbout => ({ kind: "run", run })).map((piece) =>
      threads.length > 0 ? { ...piece, part: { ...piece.part, tight: true } } : piece,
    ),
    ...discussionPieces(input),
  ];
}
