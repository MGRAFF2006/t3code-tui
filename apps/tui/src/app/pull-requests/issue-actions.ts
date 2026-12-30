/** What can be done with an issue: on its page and on its row in the list. */
import type { Issue, IssueDetails, IssueRef, IssueRow } from "../../client/areas/issues/types.ts";
import type { Choice } from "../../client/areas/pulls/types.ts";
import { browse } from "../browse.ts";
import type { Action, App, Possible } from "../types.ts";
import { type ChoiceOptions, pickChoices, pickReaction } from "./choices.ts";
import { openCreateIssue } from "./create-issue.ts";
import { isIssuePage, type IssuePage } from "./issue-page.ts";
import { issueList } from "./lists.ts";
import { begin, intoBox, pickThread, withThread } from "./start.ts";

const issuePage = (app: App): IssuePage | null => {
  const page = app.page();
  return isIssuePage(page) ? page : null;
};
interface Known {
  readonly ref: IssueRef;
  readonly number: string;
  readonly title: string;
  readonly url: string;
}
const knownOf = (app: App): Known | null => {
  const row: IssueRow | null = issueList(app)?.row() ?? null;
  return row ?? issuePage(app)?.issue.get().details ?? null;
};
const detailsOf = (app: App) => issuePage(app)?.issue.get().details ?? null;

/** Only on its page: a row does not know what the account may do. */
const change = (
  id: string,
  name: string,
  terms: ReadonlyArray<string>,
  can: (details: IssueDetails) => boolean,
  run: (app: App, issue: Issue, details: IssueDetails) => void,
): Action => ({
  id,
  name,
  terms: ["issue", ...terms],
  on: "issue",
  when: (app): Possible => {
    const details = detailsOf(app);
    if (details)
      return can(details) || (details.can.blocked ?? "Your account may not change this.");
    return issueList(app)?.row() ? "Open the issue first, with Enter." : false;
  },
  run: (app) => {
    const page = issuePage(app);
    const details = detailsOf(app);
    if (page && details) run(app, page.issue, details);
  },
});

const reference = ({ number, title, url }: Known) => `issue ${number} “${title}” (${url})`;

function start(app: App, text: string, where: "worktree" | "project"): void {
  const known = knownOf(app);
  if (!known) return;
  const { environmentId, projectId } = known.ref;
  void begin(app, {
    project: { environmentId, projectId },
    text,
    workspace: async () => ({
      ok: true,
      workspace:
        where === "project"
          ? { kind: "project" }
          : { kind: "worktree", base: null, fromOrigin: null },
    }),
    link: (handle) => handle.linkIssue(known.url),
  });
}

function work(app: App): void {
  const known = knownOf(app);
  if (!known) return;
  const text = `Work on ${reference(known)}. Read it and its comments first.`;
  app.open({
    kind: "choose",
    title: `Start work on ${known.number}`,
    answers: [
      {
        key: "1",
        label: "In a new worktree",
        note: "from the default branch",
        run: () => start(app, text, "worktree"),
      },
      { key: "2", label: "In the project's folder", run: () => start(app, text, "project") },
    ],
  });
}
function askAgent(app: App): void {
  const known = knownOf(app);
  if (!known) return;
  const comment = issuePage(app)?.about();
  const quoted =
    comment?.kind === "comment"
      ? `\n\n${comment.comment.author ?? "Somebody"} wrote:\n\n${comment.comment.text.replace(/^/gmu, "> ")}`
      : "";
  const about = `About ${reference(known)}:${quoted}`;
  app.open({
    kind: "choose",
    title: `Ask an agent about ${known.number}`,
    answers: [
      {
        key: "1",
        label: "To sort it: is it real, how big, where to begin",
        run: () =>
          start(
            app,
            `Look into ${reference(known)}. Is it a real problem, how big is it, and where would the work begin? Change nothing.`,
            "project",
          ),
      },
      {
        key: "2",
        label: "Something else, in a new thread",
        run: () =>
          app.open({
            kind: "ask",
            title: `Ask about ${known.number}`,
            placeholder: "What do you want to know?",
            multiline: true,
            enter: "start",
            run: (question) => {
              if (question.trim() === "") return "Write the question first.";
              start(app, `${about}\n\n${question.trim()}`, "project");
              return null;
            },
          }),
      },
      {
        key: "3",
        label: "In a thread you have",
        run: () =>
          pickThread(app, known.ref.environmentId, {
            title: "Ask in which thread?",
            enter: "write there",
            run: (ref) => void intoBox(app, ref, about),
          }),
      },
    ],
  });
}

const pickState = (app: App, issue: Issue, { state, can }: IssueDetails) => {
  const back = can.states.length > 0 ? state : null;
  app.open({
    kind: "pick",
    title: `Now ${state}. Move it to`,
    placeholder: "Type a state",
    enter: "move",
    rows: (query) =>
      can.states
        .filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
        .map(({ name, open }) => ({
          key: name,
          title: name,
          right: open ? "open" : "closed",
          run: () =>
            void app.act(() => issue.setState(name), {
              say: back === null ? `Now ${name}.` : `Now ${name}. ^Z undoes`,
              ...(back !== null && { undo: () => issue.setState(back) }),
            }),
        })),
  });
};

/** Trackers take the whole list, so two quick changes must not overwrite each other. */
const pickList = (
  app: App,
  issue: Issue,
  what: "labels" | "assignees",
  words: Pick<ChoiceOptions, "title" | "placeholder" | "empty" | "none">,
) => {
  let last: Promise<unknown> = Promise.resolve();
  void pickChoices(app, {
    ...words,
    load: async () => {
      const found = await issue.choices();
      return found.ok ? { ok: true, choices: found[what] } : found;
    },
    set: (_choice, _on, all: ReadonlyArray<Choice>) => {
      const ids = all.map(({ id }) => id);
      const next = last.then(() =>
        what === "labels" ? issue.setLabels(ids) : issue.setAssignees(ids),
      );
      last = next;
      return next;
    },
  });
};

export const issueActions: ReadonlyArray<Action> = [
  {
    id: "issue.work",
    name: "Start work on it",
    terms: ["issue", "thread", "agent"],
    on: "issue",
    when: (app) => knownOf(app) !== null,
    run: work,
  },
  {
    id: "issue.ask",
    name: "Ask an agent about it",
    terms: ["issue", "triage", "question"],
    on: "issue",
    when: (app) => knownOf(app) !== null,
    run: askAgent,
  },
  {
    id: "issue.link",
    name: "Link it to a thread",
    terms: ["issue"],
    on: "issue",
    when: (app) => knownOf(app) !== null,
    run: (app) => {
      const known = knownOf(app);
      if (!known) return;
      pickThread(app, known.ref.environmentId, {
        title: `Link ${known.number} to`,
        enter: "link",
        run: (ref, title) =>
          void app.act(() => withThread(app, ref, (handle) => handle.linkIssue(known.url)), {
            say: `Linked to “${title}”.`,
          }),
      });
    },
  },
  change(
    "issue.state",
    "Close it, or change its state",
    ["status", "done", "reopen"],
    ({ can }) => can.states.length > 0,
    pickState,
  ),
  change(
    "issue.labels",
    "Labels",
    ["tag"],
    ({ can }) => can.labels,
    (app, issue, { number }) =>
      pickList(app, issue, "labels", {
        title: `Labels of ${number}`,
        placeholder: "Type a label",
        empty: "There is no label with this name.",
        none: "There are no labels here.",
      }),
  ),
  change(
    "issue.assign",
    "Assign",
    ["assignee", "person"],
    ({ can }) => can.assignees,
    (app, issue, { number }) =>
      pickList(app, issue, "assignees", {
        title: `Who works on ${number}`,
        placeholder: "Type a name",
        empty: "Nobody has this name.",
        none: "There is nobody here who could be assigned.",
      }),
  ),
  {
    id: "issue.comment",
    name: "Comment",
    keys: ["i"],
    atOnce: true,
    where: ["issue:read"],
    on: "issue",
    hint: "comment",
    help: "comment",
    when: (app) => detailsOf(app)?.can.comment === true,
    run: (app) => issuePage(app)?.write("comment"),
  },
  {
    id: "issue.public",
    name: "Comment for the customer to read",
    terms: ["public", "reply"],
    on: "issue",
    when: (app) => detailsOf(app)?.can.internalComments === true,
    run: (app) => issuePage(app)?.write("public"),
  },
  change(
    "issue.title",
    "Change the title",
    ["edit", "rename"],
    ({ can }) => can.edit,
    (app) => issuePage(app)?.write("title"),
  ),
  change(
    "issue.text",
    "Change the description",
    ["edit"],
    ({ can }) => can.edit,
    (app) => issuePage(app)?.write("text"),
  ),
  {
    id: "issue.react",
    name: "React",
    terms: ["issue", "emoji"],
    on: "issue",
    when: (app) => detailsOf(app)?.can.react === true,
    run: (app) => {
      const issue = issuePage(app)?.issue;
      if (!issue) return;
      const about = issuePage(app)?.about();
      const comment = about?.kind === "comment" ? about.comment.id : null;
      const now = () => {
        const { details } = issue.get();
        if (comment === null) return details?.reactions ?? [];
        const entry = details?.entries.find(({ id }) => id === comment);
        return entry?.kind === "comment" ? entry.reactions : [];
      };
      pickReaction(app, now, (content, on) => issue.react(comment, content, on));
    },
  },
  {
    id: "issue.browser",
    name: "Open in the browser",
    terms: ["issue", "web"],
    keys: ["b"],
    where: ["issue:read", "issues:list"],
    on: "issue",
    hint: "browser",
    help: "open in the browser",
    when: (app) => knownOf(app) !== null,
    run: (app) => browse(app, knownOf(app)?.url ?? null),
  },
  {
    id: "issue.copyLink",
    name: "Copy link",
    terms: ["issue"],
    on: "issue",
    when: (app) => knownOf(app) !== null,
    run: (app) => app.copy(knownOf(app)?.url ?? "", "Link"),
  },
  {
    id: "issue.refresh",
    name: "Read it again",
    terms: ["issue", "refresh", "reload"],
    on: "issue",
    when: (app) => issuePage(app) !== null || issueList(app) !== null,
    run: (app) => {
      issuePage(app)?.issue.refresh();
      issueList(app)?.refresh();
    },
  },
  {
    id: "app.newIssue",
    name: "New issue",
    terms: ["create", "bug", "ticket", "report"],
    when: (app) =>
      app.overview().hosts.length > 0 || "Connect to a machine first. ^K “Connect” does it.",
    run: (app) => void openCreateIssue(app),
  },
];
