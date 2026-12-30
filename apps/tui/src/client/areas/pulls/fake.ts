import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Project, Result, ThreadRef } from "../../types.ts";
import { WORKING_PATCH } from "../diffs/fake.ts";
import { createDiff } from "../diffs/handle.ts";
import { splitPatch } from "../diffs/patch.ts";
import type {
  LinkedPullRequest,
  PullRequest,
  PullRequestArea,
  PullRequestDetails,
  PullRequestListView,
  PullRequestRow,
  PullRequestState,
  Remark,
  Stack,
} from "./types.ts";

const HOUR = 3_600_000;
const HOST = "github.com";
const ME = "humunkulud";
const LABELS = ["bug", "timer", "display", "docs"];
const PEOPLE = [
  ["kanako", "Kanako S."],
  ["trainer-jo", "Johanna"],
] as const;
const ok: Result = { ok: true };
/** 43 stands on 41. */
const STACK: Stack = {
  number: 7,
  base: "main",
  layers: [
    {
      number: 41,
      title: "fix(timer): keep the exact rest",
      state: "open",
      draft: false,
      headSha: "9c0d1e2f3a4b",
    },
    {
      number: 43,
      title: "feat(display): names in 日本語 and Umlaute",
      state: "open",
      draft: false,
      headSha: "9c0d1e2f3a4b",
    },
  ],
  merges: [41, 43],
  asOne: false,
  blocked: null,
};

const remark = (id: string, author: string, text: string, at: number): Remark => ({
  id,
  editable: author === ME ? "issue-comment" : null,
  author,
  text,
  at,
  url: null,
  reactions: [],
});

function start(project: Project, now: number) {
  const row = (
    number: number,
    title: string,
    branch: string,
    rest: Partial<PullRequestRow>,
  ): PullRequestRow => ({
    key: `${HOST}/judo-club/scoreboard#${number}`,
    ref: {
      environmentId: project.environmentId,
      projectId: project.id,
      host: HOST,
      repository: "judo-club/scoreboard",
      number,
    },
    title,
    url: `https://${HOST}/judo-club/scoreboard/pull/${number}`,
    author: ME,
    projectTitle: project.title,
    branch,
    base: "main",
    state: "open",
    draft: false,
    labels: [],
    review: null,
    checks: "passing",
    conflicts: false,
    forYou: false,
    mine: true,
    createdAt: now - (60 - number) * 24 * HOUR,
    updatedAt: now - number * HOUR,
    ...rest,
  });
  const rows = [
    row(41, "fix(timer): keep the exact rest", "fix/golden-score", {
      labels: ["bug", "timer"],
      review: "changes-requested",
      updatedAt: now - HOUR,
    }),
    row(43, "feat(display): names in 日本語 and Umlaute", "feat/names", {
      author: "kanako",
      mine: false,
      forYou: true,
      review: "review-required",
      checks: "pending",
      updatedAt: now - 2 * HOUR,
    }),
    row(38, "chore: update the build", "chore/build", {
      draft: true,
      checks: "failing",
      conflicts: true,
      updatedAt: now - 30 * HOUR,
    }),
    row(35, "docs: Wettkampfregeln 2027", "docs/rules", {
      state: "merged",
      review: "approved",
      labels: ["docs"],
      updatedAt: now - 90 * HOUR,
    }),
  ];
  const details = ({
    title,
    url,
    author,
    state,
    draft,
    branch,
    base,
    ref: { number },
    ...entry
  }: PullRequestRow): PullRequestDetails => {
    const open = state === "open";
    return {
      title,
      text: "The interval was made again on every resume.\n\n- `Timer` stores the **deadline**\n- 48 tests pass\n\nCloses #12.",
      url,
      author,
      state,
      draft,
      branch,
      base,
      headSha: "9c0d1e2f3a4b",
      files: 4,
      additions: 7,
      deletions: 4,
      createdAt: entry.updatedAt - 5 * HOUR,
      updatedAt: entry.updatedAt,
      mergeable: entry.conflicts ? "conflicting" : "mergeable",
      behind: entry.conflicts ? 14 : 0,
      autoMerge: false,
      review: entry.review,
      reviewers: ["kanako"],
      labels: entry.labels,
      checks: [
        {
          name: "test",
          status:
            entry.checks === "failing"
              ? "failure"
              : entry.checks === "pending"
                ? "pending"
                : "success",
          description: "48 tests",
          url: `${url}/checks`,
          required: true,
        },
        {
          name: "lint",
          status: "success",
          description: null,
          url: `${url}/checks`,
          required: false,
        },
      ],
      reactions: [{ content: "heart", count: 1, mine: false }],
      commits: [
        {
          sha: "3f1a2b4c5d6e",
          subject: "test(timer): pause twelve times",
          at: entry.updatedAt - 4 * HOUR,
        },
        { sha: "9c0d1e2f3a4b", subject: title, at: entry.updatedAt - 3 * HOUR },
      ],
      discussion: [
        {
          kind: "comment",
          ...remark(
            "c1",
            "kanako",
            "Does this also hold when the clock of the machine jumps?",
            entry.updatedAt - 2 * HOUR,
          ),
        },
        {
          kind: "thread",
          id: "t1",
          at: entry.updatedAt - HOUR,
          path: "src/timer/timer.ts",
          line: 14,
          side: "right",
          resolved: false,
          outdated: false,
          canResolve: true,
          remarks: [
            remark(
              "r1",
              "kanako",
              "Please say in the name that this is a point in time.",
              entry.updatedAt - HOUR,
            ),
          ],
          hidden: 0,
        },
      ],
      discussionCut: false,
      can: {
        actions: open
          ? [
              draft ? "ready" : "draft",
              ...(entry.conflicts || draft ? [] : (["merge"] as const)),
              "close",
            ]
          : state === "closed"
            ? ["reopen"]
            : ["revert"],
        mergeMethods: ["squash", "merge"],
        updateMethods: ["merge", "rebase"],
        verdicts: author === ME ? ["comment"] : ["comment", "approve", "request-changes"],
        comment: true,
        commentOnLines: open,
        edit: true,
        labels: true,
        reviewers: open,
        react: true,
        markViewed: true,
        artifacts: number === 41,
        stacks: number === 43,
      },
    };
  };
  return { rows, details };
}

export interface FakePulls extends PullRequestArea {
  readonly linked: (reference: string) => LinkedPullRequest | null;
}

export function fakePulls(
  simulation: Simulation,
  project: Project,
  now: number,
  thread: ThreadRef,
): FakePulls {
  const { rows: first, details } = start(project, now);
  let rows: ReadonlyArray<PullRequestRow> = first;
  const changed = new Set<() => void>();
  const open = new Map<string, Source<PullRequestState>>();
  const viewed = new Set<string>();
  let count = 0;
  const update = (key: string, patch: Partial<PullRequestRow>) => {
    rows = rows.map((row) => (row.key === key ? { ...row, ...patch } : row));
    for (const listener of changed) listener();
  };

  const pullRequest = (ref: PullRequestRow["ref"]): PullRequest => {
    const row = rows.find((entry) => entry.ref.number === ref.number);
    const key = row?.key ?? "";
    const state =
      open.get(key) ??
      createSignal<PullRequestState>({
        ref,
        loading: false,
        problem: row ? null : "This pull request could not be read.",
        details: row ? details(row) : null,
        threads:
          row?.ref.number === 41
            ? [{ ref: thread, title: "Golden score timer drifts after a pause", settled: false }]
            : [],
        stack: ref.number === 43 ? STACK : null,
      });
    open.set(key, state);
    const act = (
      action: string,
      work: (now: PullRequestDetails) => Partial<PullRequestDetails> | string | null,
    ): Promise<Result> =>
      simulation.act(`pulls.${action}`, ref.environmentId, () => {
        const before = state.get().details;
        if (!before) return fail("This pull request could not be read.");
        const patch = work(before);
        if (typeof patch === "string") return fail(patch);
        const after = { ...before, ...patch };
        state.set({ ...state.get(), details: after });
        const { title, state: now_, draft, labels, review } = after;
        update(key, { title, state: now_, draft, labels, review });
        return ok;
      });
    const mine = (text: string) => {
      count += 1;
      return remark(`mine-${count}`, ME, text, now);
    };
    return {
      get: state.get,
      subscribe: state.subscribe,
      act: (action) =>
        act(action, (before) =>
          action === "merge"
            ? {
                state: "merged",
                can: { ...before.can, actions: ["revert"] },
              }
            : action === "close"
              ? { state: "closed", can: { ...before.can, actions: ["reopen"] } }
              : action === "reopen"
                ? { state: "open", can: { ...before.can, actions: ["draft", "merge", "close"] } }
                : action === "ready" || action === "draft"
                  ? {
                      draft: action === "draft",
                      can: {
                        ...before.can,
                        actions:
                          action === "draft" ? ["ready", "close"] : ["draft", "merge", "close"],
                      },
                    }
                  : null,
        ),
      edit: ({ title, text }) =>
        act("edit", () => ({
          ...(title === undefined ? {} : { title }),
          ...(text === undefined ? {} : { text }),
        })),
      comment: (text) =>
        act("comment", ({ discussion }) =>
          text.trim() === ""
            ? "Write a comment first."
            : { discussion: [...discussion, { kind: "comment", ...mine(text) }] },
        ),
      editRemark: (id, _kind, text) =>
        act("editRemark", ({ discussion }) => ({
          discussion: discussion.map((entry) =>
            entry.kind !== "thread" && entry.id === id ? { ...entry, text } : entry,
          ),
        })),
      reply: (id, text) =>
        act("reply", ({ discussion }) => ({
          discussion: discussion.map((entry) =>
            entry.kind === "thread" && entry.id === id
              ? { ...entry, remarks: [...entry.remarks, mine(text)] }
              : entry,
          ),
        })),
      resolve: (id, resolved) =>
        act("resolve", ({ discussion }) => ({
          discussion: discussion.map((entry) =>
            entry.kind === "thread" && entry.id === id ? { ...entry, resolved } : entry,
          ),
        })),
      react: (subject, content, on) =>
        act("react", ({ reactions }) =>
          subject === null
            ? {
                reactions: on
                  ? [
                      ...reactions.filter((entry) => entry.content !== content),
                      { content, count: 1, mine: true },
                    ]
                  : reactions.filter((entry) => entry.content !== content),
              }
            : null,
        ),
      review: ({ verdict, text, comments }) =>
        act("review", ({ discussion, review }) => ({
          review:
            verdict === "approve"
              ? "approved"
              : verdict === "request-changes"
                ? "changes-requested"
                : review,
          discussion: [
            ...discussion,
            { kind: "review", verdict, ...mine(text) },
            ...comments.map(({ path, position, text: body }) => ({
              kind: "thread" as const,
              id: `thread-${(count += 1)}`,
              at: now,
              path,
              line: "newLine" in position ? position.newLine : position.oldLine,
              side: "newLine" in position ? ("right" as const) : ("left" as const),
              resolved: false,
              outdated: false,
              canResolve: true,
              remarks: [mine(body)],
              hidden: 0,
            })),
          ],
        })),
      labels: () =>
        simulation.act("pulls.labels", ref.environmentId, () => ({
          ok: true as const,
          choices: LABELS.map((label) => ({
            id: label,
            label,
            detail: null,
            on: state.get().details?.labels.includes(label) === true,
          })),
        })),
      setLabel: (id, on) =>
        act("setLabel", ({ labels }) => ({
          labels: on ? [...labels, id] : labels.filter((label) => label !== id),
        })),
      reviewers: () =>
        simulation.act("pulls.reviewers", ref.environmentId, () => ({
          ok: true as const,
          choices: PEOPLE.map(([login, name]) => ({
            id: `user:${login}`,
            label: login,
            detail: name,
            on: state.get().details?.reviewers.includes(login) === true,
          })),
        })),
      setReviewer: (id, on) =>
        act("setReviewer", ({ reviewers }) => {
          const login = id.slice(id.indexOf(":") + 1);
          return {
            reviewers: on ? [...reviewers, login] : reviewers.filter((entry) => entry !== login),
          };
        }),
      viewed: () =>
        simulation.act("pulls.viewed", ref.environmentId, () => ({
          ok: true as const,
          paths: [...viewed].flatMap((entry) =>
            entry.startsWith(`${key}:`) ? [entry.slice(key.length + 1)] : [],
          ),
        })),
      setViewed: (path, on) =>
        simulation.act("pulls.setViewed", ref.environmentId, () => {
          if (on) viewed.add(`${key}:${path}`);
          else viewed.delete(`${key}:${path}`);
          return ok;
        }),
      checkOut: (where = "worktree") =>
        simulation.act("pulls.checkOut", ref.environmentId, () => ({
          ok: true as const,
          path:
            where === "project"
              ? project.path
              : `/home/mathis/.t3/worktrees/scoreboard/pr-${ref.number}`,
          current: true,
          branch: row?.branch ?? "main",
        })),
      stack: () =>
        simulation.act("pulls.stack", ref.environmentId, () => ({
          ok: true as const,
          stack: ref.number === 43 ? STACK : null,
          along: rows
            .filter((each) => ref.number === 43 && each.ref.number === 41)
            .map((each) => ({ number: 41, details: details(each) })),
        })),
      artifacts: () =>
        simulation.act("pulls.artifacts", ref.environmentId, () => ({
          ok: true as const,
          more: false,
          artifacts: [
            {
              name: "Messung der Pausen",
              author: "kanako",
              sha: "9c0d1e2f3a4b",
              text: "Zwölf Pausen: vorher **4 s** zu lang, jetzt **0 s**.",
              url: `${row?.url}/artifacts/1`,
            },
            {
              name: "Display before and after",
              author: null,
              sha: null,
              text: null,
              url: `${row?.url}/artifacts/2`,
            },
          ],
        })),
      refresh: () => {},
      close: () => {},
    };
  };

  return {
    pullRequest,
    linked: (reference) => {
      const number = Number(/(\d+)\/?$/u.exec(reference.trim())?.[1]);
      const row = rows.find((entry) => entry.ref.number === number);
      return row
        ? {
            key: row.key,
            ref: row.ref,
            title: row.title,
            url: row.url,
            state: row.state,
            draft: row.draft,
            checks: row.checks,
            review: row.review,
            watched: false,
          }
        : null;
    },
    pullRequestDiff: (ref, commit) =>
      createDiff(
        commit === undefined
          ? { kind: "pull request", number: ref.number }
          : { kind: "commit", sha: commit },
        async () => {
          const read = await simulation.act("pulls.diff", ref.environmentId, () => ok);
          if (!read.ok) return read;
          const parts = splitPatch(WORKING_PATCH);
          return {
            ok: true,
            value: {
              files: parts.map(({ text: _text, ...file }) => ({
                ...file,
                id: file.path,
                repository: null,
              })),
              base: null,
              truncated: false,
              patch: async ({ path }) => ({
                ok: true,
                text: parts.find((part) => part.path === path)?.text ?? "",
              }),
            },
          };
        },
      ),
    pullRequests: (first_ = {}) => {
      const state = createSignal<PullRequestListView>({
        search: { state: "open", involvement: "all", query: "", sort: "updated", ...first_ },
        rows: [],
        loading: true,
        more: false,
        problem: null,
        failures: [
          { project: "homelab", message: "Nobody is signed in to git.homelab.lan on laptop." },
        ],
      });
      const load = () => {
        const { search } = state.get();
        state.set({ ...state.get(), loading: true });
        void simulation
          .act("pulls.list", null, () => null)
          .then((failed) => {
            if (state.get().search !== search) return;
            const words = search.query.trim().toLowerCase();
            state.set({
              ...state.get(),
              loading: false,
              problem: failed?.message ?? null,
              rows: failed
                ? state.get().rows
                : rows
                    .toSorted((a, b) =>
                      search.sort === "updated"
                        ? 0
                        : (b.createdAt - a.createdAt) * (search.sort === "newest" ? 1 : -1),
                    )
                    .filter(
                      (row) =>
                        (search.state === "all" || row.state === search.state) &&
                        (search.involvement === "all" ||
                          (search.involvement === "authored" ? row.mine : row.forYou)) &&
                        `${row.title} ${row.branch} #${row.ref.number} ${row.labels.join(" ")}`
                          .toLowerCase()
                          .includes(words),
                    ),
            });
          });
      };
      changed.add(load);
      load();
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (search) => {
          state.set({ ...state.get(), search: { ...state.get().search, ...search } });
          load();
        },
        loadMore: () => simulation.act("pulls.more", null, () => ok),
        refresh: load,
        close: () => void changed.delete(load),
      };
    },
  };
}
