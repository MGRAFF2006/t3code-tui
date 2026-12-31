/** The commit as a form: which files, the message, the branch, and what follows. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitAction, GitState } from "../../client/areas/git/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { count } from "../format.ts";
import { halfWritten } from "../half-written.ts";
import type { App, PickRow } from "../types.ts";
import type { Repository } from "./repository.ts";

export type After = "commit" | "commit_push" | "commit_push_pr";

const AFTER: ReadonlyArray<readonly [After, value: string, words: string]> = [
  ["commit", "stay here", "Commit"],
  ["commit_push", "push", "Commit and push"],
  ["commit_push_pr", "push and create a pull request", "Commit, push and create pull request"],
];

/** What was chosen, kept for each thread until it was committed. The message is on the disk. */
interface Filled {
  onNewBranch: boolean;
  /** Where a commit on a new branch failed. The branch may have been made before that. */
  failedOn?: string | null;
}
const filled = new WeakMap<App["client"], Map<string, Filled>>();

/** Asks before something reaches the default branch, with T3's words. */
export function confirmed(
  app: App,
  state: GitState,
  action: GitAction,
  run: (onNewBranch: boolean) => void,
  /** The question was closed, after an answer too. */
  closed?: () => void,
): void {
  const question = state.confirm[action];
  if (!question) {
    run(false);
    return;
  }
  app.open({
    kind: "choose",
    title: question.title,
    text: question.text,
    ...(closed && { closed: () => queueMicrotask(closed) }),
    answers: [
      { key: "y", label: question.proceed, run: () => run(false) },
      { key: "b", label: "Do it on a new branch instead", run: () => run(true) },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

export function openCommit(
  app: App,
  input: {
    readonly key: string;
    readonly environmentId: EnvironmentId;
    readonly repository: Repository;
    /** Paths that go in. null: all of them. */
    readonly files: ReadonlyArray<string> | null;
    /** How many files the person sees going in, and how many there are. */
    readonly counts: { readonly going: number; readonly all: number };
    readonly after?: After;
    readonly close: () => void;
    readonly done: () => void;
  },
): void {
  const { key, repository, files, counts } = input;
  const all = filled.get(app.client) ?? new Map<string, Filled>();
  filled.set(app.client, all);
  const values = all.get(key) ?? { onNewBranch: false };
  all.set(key, values);
  const message = halfWritten(app, input.environmentId, `commit:${key}`);
  let after: After = input.after ?? "commit";
  const words = () => AFTER.find(([value]) => value === after)!;

  const commit = () => {
    const state = repository.state();
    const go = (onNewBranch: boolean) => {
      app.closeSheets();
      void repository
        .run("Committing", (git) =>
          git.run(after, {
            ...(message.get().trim() === "" ? {} : { message: message.get() }),
            ...(files === null ? {} : { files }),
            ...(onNewBranch ? { onNewBranch: true } : {}),
          }),
        )
        .then((result) => {
          // A refused commit keeps what was written, so it only has to be started again.
          if (result.ok) {
            all.delete(key);
            message.set("");
            input.done();
          } else if (onNewBranch) values.failedOn = state.branch;
          input.close();
        });
    };
    if (values.onNewBranch) go(true);
    else confirmed(app, state, after, go);
  };
  const cycle = () => {
    const at = AFTER.findIndex(([value]) => value === after);
    const { remote } = repository.state();
    after = remote ? AFTER[(at + 1) % AFTER.length]![0] : "commit";
    if (!remote) app.fail("There is no remote to push to. ^K “Publish repository” makes one.");
    app.redraw();
  };
  const rows = (): ReadonlyArray<PickRow> => {
    const { branch } = repository.state();
    // The state of the repository comes a moment after the failure, so it is compared here.
    if (values.failedOn !== undefined && branch !== values.failedOn) {
      values.onNewBranch = false;
      delete values.failedOn;
    }
    const text = message.get();
    const first = text.trim().split("\n", 1)[0] ?? "";
    return [
      {
        ...formRow(
          "files",
          "Files",
          files === null ? `all ${counts.all}` : `${counts.going} of ${counts.all}`,
          "v on a file takes it out",
        ),
        enter: "back to the files",
        run: () => app.closeSheets(),
      },
      {
        ...formRow(
          "message",
          "Message",
          first === "" ? "written for you" : first,
          first === "" ? "from the changes" : text.trim().includes("\n") ? "and more" : undefined,
        ),
        writes: true,
        enter: "write",
        run: () =>
          app.open({
            kind: "ask",
            title: "Commit message",
            placeholder: "Leave it empty and T3 writes one from the changes",
            text,
            draft: message,
            multiline: true,
            enter: "keep",
            run: () => null,
          }),
      },
      {
        ...formRow(
          "branch",
          "Branch",
          values.onNewBranch ? "a new one" : (branch ?? "none"),
          values.onNewBranch ? "named after the changes" : undefined,
        ),
        run: () => {
          values.onNewBranch = !values.onNewBranch;
          app.redraw();
        },
      },
      { ...formRow("after", "Then", words()[1]), run: cycle },
      {
        ...formAction(
          "go",
          `${words()[2]}${files === null ? "" : ` ${count(counts.going, "file")}`}`,
        ),
        enter: "commit",
        run: commit,
      },
    ];
  };
  let committing = false;
  app.open({
    kind: "form",
    title: "Commit",
    start: () => (message.get().trim() === "" ? "message" : "go"),
    rows: () =>
      rows().map((row) =>
        row.key === "go"
          ? {
              ...row,
              run: () => {
                committing = true;
                row.run();
              },
            }
          : row,
      ),
    closed: () => {
      if (!committing) input.close();
    },
  });
}
