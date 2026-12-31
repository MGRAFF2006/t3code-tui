/** What a diff can show, by name, and the pick that changes it. */
import type { Commit, DiffSource } from "../../client/areas/diffs/types.ts";
import type { Repository } from "../../client/areas/repositories/types.ts";
import type { Entry, OpenThread } from "../../client/types.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { nameOfMessage } from "../conversation/contexts.ts";
import { age, clockTime, count } from "../format.ts";
import type { App, PickRow } from "../types.ts";

type Turn = Extract<Entry, { kind: "changes" }>;

export const turnsOf = ({ entries }: OpenThread): ReadonlyArray<Turn> =>
  entries.filter((entry): entry is Turn => entry.kind === "changes");

export const sameSource = (one: DiffSource, other: DiffSource): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** The first words of the message a turn answered. */
function asked({ entries }: OpenThread, turn: Turn): string {
  const at = entries.indexOf(turn);
  const message = entries
    .slice(0, at)
    .findLast((entry) => entry.kind === "message" && entry.from !== "agent");
  return message?.kind === "message" ? nameOfMessage(message.text) : "";
}

export function sourceTitle(
  source: DiffSource,
  base: string | null,
  commits: ReadonlyArray<Commit>,
): string {
  switch (source.kind) {
    case "turn":
      return "Turn changes";
    case "thread":
      return "Thread changes";
    case "working":
      return "Uncommitted";
    case "branch":
      return `Against ${source.base ?? base ?? "the main branch"}`;
    case "commit": {
      const known = commits.find((commit) => commit.sha === source.sha);
      return known
        ? `${known.sha.slice(0, 7)} ${known.subject}`
        : `Commit ${source.sha.slice(0, 7)}`;
    }
    // Sources that other pages open, under their own title.
    default:
      return "Changes";
  }
}

const NAMES = 14;

export function pickSource(
  app: App,
  input: {
    readonly now: DiffSource;
    readonly thread: () => OpenThread;
    readonly commits: () => ReadonlyArray<Commit>;
    /** Why there are none, or that they are on their way. */
    readonly withoutCommits: () => string;
    readonly uncommitted: () => number | null;
    /** Repositories of the diff that is open, when there are several. */
    readonly repositories: () => ReadonlyArray<string>;
    readonly repository: string | null;
    /** The thread's own folder is one. */
    readonly isRepository: boolean;
    /** The repository this page is about, when it is one of the others. */
    readonly folder: string | undefined;
    readonly others: ReadonlyArray<Repository>;
    readonly choose: (source: DiffSource) => void;
    readonly chooseRepository: (name: string | null) => void;
    /** In the thread's own folder, or in another repository. */
    readonly chooseBranch: (repository: string | undefined) => void;
  },
): void {
  const { now, choose, chooseRepository } = input;
  interface Choice {
    readonly group: string;
    readonly label: string;
    readonly note?: string;
    readonly right?: string;
    readonly on: boolean;
    readonly disabled?: string;
    readonly run: () => void;
  }
  const choices = (): ReadonlyArray<Choice> => {
    const thread = input.thread();
    const at = app.clock.now();
    const turns = turnsOf(thread).toReversed();
    const files = input.uncommitted();
    const of = (
      group: string,
      label: string,
      source: DiffSource,
      more: Partial<Choice> = {},
    ): Choice => ({
      group,
      label,
      on: sameSource(now, source),
      run: () => choose(source),
      ...more,
    });
    const base = now.kind === "branch" ? now.base : null;
    const another = (group: string, repository: string | undefined): Choice => {
      const on = base !== null && input.folder === repository;
      return {
        group,
        label: "Against another branch",
        on,
        ...(on && { note: base }),
        run: () => input.chooseBranch(repository),
      };
    };
    const turnChoices = turns.map((turn, index) =>
      of(
        "Turns",
        index === 0 ? "Last turn" : `Turn at ${clockTime(turn.at)}`,
        { kind: "turn", runId: turn.runId },
        {
          note: asked(thread, turn),
          right: `${count(turn.files, "file")}  ${age(turn.at, at)}`,
        },
      ),
    );
    const commits = input.commits();
    return [
      ...input.repositories().flatMap((name, index): ReadonlyArray<Choice> => [
        ...(index === 0
          ? [
              {
                group: "Repository",
                label: "All of them",
                on: input.repository === null,
                run: () => chooseRepository(null),
              },
            ]
          : []),
        {
          group: "Repository",
          label: name === "" ? "This folder" : name,
          on: input.repository === name,
          run: () => chooseRepository(name),
        },
      ]),
      ...turnChoices.slice(0, 1),
      of("Thread", "Everything it changed", { kind: "thread" }),
      ...(input.isRepository
        ? [
            of(
              "Git",
              "Uncommitted",
              { kind: "working" },
              files === null || input.folder !== undefined ? {} : { note: count(files, "file") },
            ),
            of("Git", "Against the main branch", { kind: "branch", base: null }),
            another("Git", undefined),
          ]
        : []),
      ...input.others.flatMap(({ name, folder: repository }) => [
        of(
          name,
          "Uncommitted",
          { kind: "working", repository },
          files === null || input.folder !== repository ? {} : { note: count(files, "file") },
        ),
        of(name, "Against the main branch", { kind: "branch", base: null, repository }),
        another(name, repository),
      ]),
      ...(commits.length === 0 && (input.isRepository || input.folder !== undefined)
        ? [
            {
              group: "Commits",
              label: "None to show",
              on: false,
              disabled: input.withoutCommits(),
              run: () => {},
            },
          ]
        : []),
      ...commits.map((commit) =>
        of(
          "Commits",
          `${commit.sha.slice(0, 7)} ${commit.subject}`,
          {
            kind: "commit",
            sha: commit.sha,
            ...(input.folder !== undefined && { repository: input.folder }),
          },
          {
            right: age(commit.committedAt, at),
          },
        ),
      ),
      ...turnChoices.slice(1),
    ];
  };
  app.open({
    kind: "pick",
    title: "Changes to show",
    placeholder: "Type to filter: turn, uncommitted, a commit",
    enter: "show",
    empty: "Nothing matches.",
    rows: (query) => {
      const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
      let group = "";
      const fits = (...parts: ReadonlyArray<string>) => {
        const text = parts.join(" ").toLowerCase();
        return words.every((word) => text.includes(word));
      };
      const all = choices().filter(({ group: name, label, note = "" }) => fits(name, label, note));
      const isNamed = ({ group: name, label }: Choice) => fits(name, label);
      // What a row is comes before what somebody once wrote about a turn.
      return [...all.filter(isNamed), ...all.filter((each) => !isNamed(each))].map(
        (choice, index): PickRow => {
          const first = choice.group !== group;
          group = choice.group;
          return {
            key: `${index}:${choice.label}`,
            before: [
              { text: padded(first ? choice.group : "", NAMES), style: QUIET },
              { text: choice.on ? `${SYMBOLS.done} ` : "  ", style: { bold: true } },
            ],
            title: choice.label,
            on: choice.on,
            note: choice.note,
            right: choice.right,
            disabled: choice.disabled,
            run: choice.run,
          };
        },
      );
    },
  });
}
