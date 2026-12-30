/** What can be done with a pull request: on its page, in its review, and on its row in the list. */
import type {
  PullRequest,
  PullRequestDetails,
  PullRequestRef,
  PullRequestRow,
} from "../../client/areas/pulls/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { browse } from "../browse.ts";
import type { Action, App, Possible } from "../types.ts";
import { pickChoices, pickReaction } from "./choices.ts";
import { watch } from "./links.ts";
import { pullList } from "./lists.ts";
import { mergeable, openMerge, STEPS, takeStep, updateBranch } from "./merge.ts";
import type { PullAbout } from "./pull-parts.ts";
import { isPullPage, type PullPage } from "./pull-page.ts";
import { isReview, openReview, type ReviewPage } from "./review.ts";
import { reviewDrafts } from "./review-drafts.ts";
import { type Begin, begin, intoBox, loaded, pickThread, withThread } from "./start.ts";
import { openSubmit } from "./submit.ts";

const READ = ["pull:read", "review:read", "pulls:list"];

export const pullPage = (app: App): PullPage | null => {
  const page = app.page();
  return isPullPage(page) ? page : null;
};
export const reviewPage = (app: App): ReviewPage | null => {
  const page = app.page();
  return isReview(page) ? page : null;
};
/** The one that is open. A row of the list has none yet. */
const pullOf = (app: App): PullRequest | null =>
  pullPage(app)?.pull ?? reviewPage(app)?.pull ?? null;
const rowOf = (app: App): PullRequestRow | null => pullList(app)?.row() ?? null;

interface Known {
  readonly ref: PullRequestRef;
  readonly title: string;
  readonly url: string;
  readonly branch: string;
}
function knownOf(app: App): Known | null {
  const row = rowOf(app);
  if (row) return row;
  const pull = pullOf(app);
  const details = pull?.get().details;
  return pull && details ? { ...details, ref: pull.get().ref } : null;
}

/** Reads the pull request of a row first. The page of one has it already. */
async function withPull(app: App, run: (pull: PullRequest) => void): Promise<void> {
  const open = pullOf(app);
  if (open) {
    run(open);
    return;
  }
  const row = rowOf(app);
  if (!row) return;
  const pull = app.client.pullRequest(row.ref);
  await app.busy(
    `Reading #${row.ref.number}`,
    new Promise<void>((resolve) => {
      let stop = () => {};
      const look = () => {
        const { loading, details, problem } = pull.get();
        if (details === null && (loading || problem === null)) return;
        stop();
        resolve();
      };
      stop = pull.subscribe(look);
      look();
    }),
  );
  const { details, problem } = pull.get();
  if (details === null) app.fail(problem ?? "It could not be read.");
  else run(pull);
  // A sheet may still use it. It goes with the list it was opened from.
  borrowed.set(app.client, [...(borrowed.get(app.client) ?? []), pull]);
}
const borrowed = new WeakMap<App["client"], ReadonlyArray<PullRequest>>();
/** Called when no sheet can need them any more. */
const giveBack = (app: App) => {
  for (const pull of borrowed.get(app.client) ?? []) pull.close();
  borrowed.delete(app.client);
};

/** `can` decides once the details are known, `row` before that. */
const act = (
  id: string,
  name: string,
  terms: ReadonlyArray<string>,
  options: {
    readonly can: (details: PullRequestDetails) => Possible;
    readonly row: (row: PullRequestRow) => boolean;
    readonly run: (app: App, pull: PullRequest) => void;
  },
): Action => ({
  id,
  name,
  terms: ["pr", ...terms],
  on: "pull",
  when: (app) => {
    const row = rowOf(app);
    if (row) return options.row(row);
    const details = pullOf(app)?.get().details;
    return details ? options.can(details) : false;
  },
  run: (app) => {
    giveBack(app);
    const isHere = app.here();
    void withPull(app, (pull) => {
      const { details, ref } = pull.get();
      if (!details || !isHere(`You went on, so nothing was done with #${ref.number}.`)) return;
      const can = options.can(details);
      if (can === true) options.run(app, pull);
      else app.fail(can === false ? "That is not possible here now." : can);
    });
  },
});
const isOpenRow = ({ state }: PullRequestRow) => state === "open";
const may = (allowed: boolean): Possible => allowed || "Your account may not change this.";

const ROWS: Readonly<Record<string, (row: PullRequestRow) => boolean>> = {
  ready: (row) => isOpenRow(row) && row.draft,
  draft: (row) => isOpenRow(row) && !row.draft && row.mine,
  close: isOpenRow,
  reopen: ({ state }) => state === "closed",
};

const steps: ReadonlyArray<Action> = STEPS.map((step) =>
  act(`pull.${step.action}`, step.name, step.terms, {
    can: ({ can }) => can.actions.includes(step.action),
    row: (row) => ROWS[step.action]?.(row) ?? false,
    run: (app, pull) => takeStep(app, pull, step),
  }),
);

const reference = ({ ref, title, url }: Known) => `pull request #${ref.number} “${title}” (${url})`;
/** What the bar stands at, so that the agent looks at the same place. */
function context(app: App): string {
  const quote = reviewPage(app)?.act.quote();
  if (quote) return `\n\nAbout ${quote}`;
  const about: PullAbout | null = pullPage(app)?.about() ?? null;
  if (about?.kind === "thread" && about.thread.path !== null) {
    const line = about.thread.line === null ? "" : `, line ${about.thread.line}`;
    const said = about.thread.remarks.map(({ author, text }) => `${author ?? "Somebody"}: ${text}`);
    return `\n\nAbout \`${about.thread.path}\`${line}:\n\n${said.join("\n\n").replace(/^/gmu, "> ")}\n`;
  }
  if (about?.kind === "remark")
    return `\n\n${about.remark.author ?? "Somebody"} wrote:\n\n${about.remark.text.replace(/^/gmu, "> ")}\n`;
  if (about?.kind === "check") return `\n\nAbout the check “${about.check.name}”.`;
  return "";
}

function work(app: App, known: Known, text: string): void {
  const isHere = app.here();
  void withPull(app, (pull) => {
    const { environmentId, projectId } = known.ref;
    const wanted: Begin = {
      project: { environmentId, projectId },
      text,
      workspace: async () => {
        // Git has a branch in one folder only. Is it the project's own, the work goes on there.
        const found = await app.client.branches(environmentId, projectId);
        const current = found.ok && found.branches.find((branch) => branch.current);
        if (current && current.name === known.branch)
          return { ok: true, workspace: { kind: "project" } };
        const out = await pull.checkOut();
        if (!out.ok) return out;
        if (!out.current)
          app.whenQuiet(
            "The worktree has commits or edits of its own, so it is not the newest state.",
          );
        return {
          ok: true,
          workspace: { kind: "existing", path: out.path, branch: out.branch },
        };
      },
      link: (handle) => handle.linkPullRequest(known.url),
    };
    void begin(app, wanted, isHere);
  });
}
function askAgent(app: App): void {
  const known = knownOf(app);
  if (!known) return;
  const text = `About ${reference(known)}:${context(app)}\n\n`;
  app.open({
    kind: "choose",
    title: `Ask an agent about #${known.ref.number}`,
    answers: [
      {
        key: "1",
        label: "In a new thread, on its branch",
        run: () =>
          app.open({
            kind: "ask",
            title: `Ask about #${known.ref.number}`,
            placeholder: "What do you want to know, or have done?",
            multiline: true,
            enter: "start",
            run: (question) => {
              if (question.trim() === "") return "Write the question first.";
              work(app, known, `${text}${question.trim()}`);
              return null;
            },
          }),
      },
      {
        key: "2",
        label: "In a thread you have",
        run: () =>
          pickThread(app, known.ref.environmentId, {
            title: "Ask in which thread?",
            enter: "write there",
            run: (ref) => void intoBox(app, ref, text.trimEnd()),
          }),
      },
    ],
  });
}

const linkedThreads = (app: App) => pullOf(app)?.get().threads ?? [];
function watchLinked(app: App): void {
  const known = knownOf(app);
  const go = (ref: ThreadRef) =>
    void withThread(app, ref, async (handle) => {
      await loaded(handle);
      const linked = handle.get().pullRequests.find(({ url }) => url === known?.url);
      if (linked) watch(app, handle, linked);
      else app.fail("The thread does not have it any more.");
    });
  const threads = linkedThreads(app);
  const [only, ...others] = threads;
  if (only && others.length === 0) go(only.ref);
  else
    app.open({
      kind: "pick",
      title: "Which thread goes on when something happens?",
      placeholder: "Type to filter",
      enter: "watch, or stop",
      rows: (query) =>
        threads
          .filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()))
          .map(({ ref, title }) => ({ key: ref.threadId, title, run: () => go(ref) })),
    });
}

export const pullActions: ReadonlyArray<Action> = [
  {
    id: "pull.changes",
    name: (app) => (reviewPage(app) ? "Leave the changes" : "Review the changes"),
    terms: ["pr", "diff", "files"],
    keys: ["ctrl+d"],
    where: ["pull", "review", "pulls"],
    on: "pull",
    hint: "changes",
    help: "its changes, and back",
    when: (app) => reviewPage(app) !== null || knownOf(app) !== null,
    run: (app) => {
      const known = knownOf(app);
      if (reviewPage(app)) app.leave(app.page());
      else if (known) openReview(app, known.ref);
    },
  },
  act("pull.submit", "Submit review", ["approve", "request changes", "comment"], {
    can: ({ can, state }) =>
      can.verdicts.length > 0 || (state === "open" ? "Your account may not review this." : false),
    row: isOpenRow,
    run: (app, pull) => openSubmit(app, pull, reviewDrafts(app, pull.get().ref)),
  }),
  act("pull.merge", "Merge", ["squash", "rebase"], {
    can: mergeable,
    row: (row) => isOpenRow(row) && !row.draft,
    run: (app, pull) => void openMerge(app, pull),
  }),
  act("pull.autoMerge", "Merge once everything passed", ["auto-merge", "automatic"], {
    can: ({ can }) => can.actions.includes("enable-auto-merge"),
    row: () => false,
    run: (app, pull) => void openMerge(app, pull, "enable-auto-merge"),
  }),
  {
    id: "pull.work",
    name: "Work on it in a new thread",
    terms: ["pr", "start", "check out", "agent"],
    on: "pull",
    when: (app) => knownOf(app) !== null,
    run: (app) => {
      const known = knownOf(app);
      if (known)
        work(
          app,
          known,
          `Work on ${reference(known)}. Read its description, its checks and its open discussions first.`,
        );
    },
  },
  {
    id: "pull.ask",
    name: "Ask an agent about it",
    terms: ["pr", "question", "explain"],
    on: "pull",
    when: (app) => knownOf(app) !== null,
    run: askAgent,
  },
  {
    id: "pull.link",
    name: "Link it to a thread",
    terms: ["pr"],
    on: "pull",
    when: (app) => knownOf(app) !== null,
    run: (app) => {
      const known = knownOf(app);
      if (!known) return;
      pickThread(app, known.ref.environmentId, {
        title: `Link #${known.ref.number} to`,
        enter: "link",
        run: (ref, title) =>
          void app.act(() => withThread(app, ref, (handle) => handle.linkPullRequest(known.url)), {
            say: `Linked to “${title}”.`,
          }),
      });
    },
  },
  {
    id: "pull.watch",
    name: "Watch it, or stop watching",
    terms: ["pr", "checks", "wake", "babysit"],
    on: "pull",
    when: (app) =>
      rowOf(app) !== null || pullOf(app)?.get().details?.state !== "open"
        ? false
        : linkedThreads(app).length > 0 ||
          "“Link it to a thread” comes first. That thread then goes on.",
    run: watchLinked,
  },
  act("pull.labels", "Labels", ["tag"], {
    can: ({ can }) => may(can.labels),
    row: () => true,
    run: (app, pull) =>
      void pickChoices(app, {
        title: `Labels of #${pull.get().ref.number}`,
        placeholder: "Type a label",
        empty: "There is no label with this name.",
        none: "This repository has no labels.",
        load: () => pull.labels(),
        set: ({ id }, on) => pull.setLabel(id, on),
      }),
  }),
  act("pull.reviewers", "Reviewers", ["ask for a review", "assign"], {
    can: ({ can }) => may(can.reviewers),
    row: isOpenRow,
    run: (app, pull) =>
      void pickChoices(app, {
        title: `Reviewers of #${pull.get().ref.number}`,
        placeholder: "Type a name",
        empty: "Nobody with this name can be asked.",
        none: "There is nobody else in this repository who could be asked.",
        searches: true,
        load: (query) => pull.reviewers(query),
        set: ({ id }, on) => pull.setReviewer(id, on),
      }),
  }),
  act("pull.update", "Bring the branch up to date", ["update branch", "rebase"], {
    can: ({ can, behind }) => can.actions.includes("update-branch") && behind !== 0,
    row: () => false,
    run: updateBranch,
  }),
  ...steps,
  ...(["title", "text"] as const).map((what): Action => ({
    id: `pull.${what}`,
    name: what === "title" ? "Change the title" : "Change the description",
    terms: ["pr", "edit", "rename"],
    on: "pull",
    when: (app) => {
      const details = pullPage(app)?.pull.get().details;
      return details ? may(details.can.edit) : false;
    },
    run: (app) => pullPage(app)?.write(what),
  })),
  {
    id: "pull.react",
    name: "React to it",
    terms: ["pr", "emoji"],
    on: "pull",
    when: (app) => pullPage(app)?.pull.get().details?.can.react === true,
    run: (app) => {
      const pull = pullPage(app)?.pull;
      if (pull)
        pickReaction(
          app,
          () => pull.get().details?.reactions ?? [],
          (content, on) => pull.react(null, content, on),
        );
    },
  },
  {
    id: "pull.browser",
    name: "Open in the browser",
    terms: ["pr", "web", "github"],
    keys: ["b"],
    where: READ,
    on: "pull",
    hint: "browser",
    help: "open in the browser",
    when: (app) => knownOf(app) !== null,
    run: (app) => {
      const about = pullPage(app)?.about();
      const url =
        about?.kind === "check"
          ? about.check.url
          : about?.kind === "remark"
            ? about.remark.url
            : about?.kind === "thread"
              ? (about.thread.remarks[0]?.url ?? null)
              : null;
      browse(app, url ?? knownOf(app)?.url ?? null);
    },
  },
  ...(
    [
      ["link", "Copy link", ({ url }: Known) => url, "Link"],
      ["number", "Copy number", ({ ref }: Known) => `#${ref.number}`, "Number"],
      ["branch", "Copy branch name", ({ branch }: Known) => branch, "Branch"],
    ] as const
  ).map(([id, name, of, what]): Action => ({
    id: `pull.copy.${id}`,
    name,
    terms: ["pr"],
    on: "pull",
    when: (app) => knownOf(app) !== null,
    run: (app) => {
      const known = knownOf(app);
      if (known) app.copy(of(known), what);
    },
  })),
  {
    id: "pull.refresh",
    name: "Read it again",
    terms: ["pr", "refresh", "reload"],
    on: "pull",
    when: (app) => pullOf(app) !== null || pullList(app) !== null,
    run: (app) => {
      pullOf(app)?.refresh();
      pullList(app)?.refresh();
    },
  },
];
