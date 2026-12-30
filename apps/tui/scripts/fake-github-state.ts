/** What T3's fake GitHub host lacks, kept in memory: everything that writes, review threads and issues. See `fake-github`. */
// oxlint-disable -- a plain test double without types; its only reader is the T3 server, which checks every answer
const iso = (ms: number) => new Date(ms).toISOString();
const user = (login: string) => ({
  __typename: "User",
  id: `U_${login}`,
  login,
  name: login,
  avatarUrl: "https://bench.test/a.png",
});
const page = (nodes: ReadonlyArray<unknown>) => ({
  totalCount: nodes.length,
  pageInfo: { hasNextPage: false, endCursor: null, hasPreviousPage: false, startCursor: null },
  nodes,
});
/** `stack`: pull requests that build on each other, the lowest first. */
export function makeState(me: string, stack: ReadonlyArray<number> = []) {
  const born = Date.now();
  const url = (kind: string, n: unknown) => `https://bench.test/bench/project/${kind}/${n}`;
  const prs = new Map<number, any>();
  const pr = (n: number) => {
    let v = prs.get(n);
    if (!v)
      prs.set(
        n,
        (v = {
          labels: n === 1 ? ["bug"] : [],
          reviewers: [],
          comments: [],
          reviews: [],
          viewed: new Set(),
          reactions: new Map(),
          threads:
            n === 1
              ? [
                  {
                    id: "PRRT_1",
                    isResolved: false,
                    isOutdated: false,
                    path: "src/module0.ts",
                    line: 3,
                    diffSide: "RIGHT",
                    comments: [
                      {
                        id: "PRRC_1",
                        author: user("kanako"),
                        body: "Why is this moved?",
                        at: born - 60_000,
                      },
                    ],
                  },
                ]
              : [],
        }),
      );
    return v;
  };
  let count = 0;
  const next = (p: string) => `${p}_${++count}`;
  const reactions = new Map<string, Set<string>>();
  const groups = (id: string) =>
    [...(reactions.get(id) ?? [])].map((content) => ({
      content,
      viewerHasReacted: true,
      reactors: { totalCount: 1 },
      named: { nodes: [user(me)] },
    }));
  const comment = (c: any, link: string) => ({
    __typename: "x",
    id: c.id,
    body: c.body,
    author: c.author,
    createdAt: iso(c.at),
    lastEditedAt: c.edited ? iso(c.at) : null,
    url: `${link}#${c.id}`,
    isMinimized: false,
    reactionGroups: groups(c.id),
  });
  const issues = new Map<number, any>();
  const addIssue = (
    n: number,
    title: string,
    body: string,
    labels: string[],
    assignees: string[],
    author = "kanako",
  ) => {
    const v = {
      id: `I_${n}`,
      number: n,
      title,
      body,
      labels,
      assignees,
      author,
      state: "OPEN",
      stateReason: null,
      comments: [] as any[],
      at: Date.now(),
    };
    issues.set(n, v);
    return v;
  };
  addIssue(12, "Golden score loses seconds", "It drifts.", ["bug"], []);
  addIssue(19, "Larger font", "For the hall.", [], [me]);
  const labels = [
    { name: "bug", color: "d73a4a", description: "Broken" },
    { name: "timer", color: "00ff00", description: null },
  ];
  const people = [user(me), user("kanako"), user("jo")];
  const issueNode = (i: any) => ({
    __typename: "Issue",
    id: i.id,
    number: i.number,
    title: i.title,
    url: url("issues", i.number),
    body: i.body,
    state: i.state,
    stateReason: i.stateReason,
    createdAt: iso(i.at - 1e6),
    updatedAt: iso(i.at),
    closedAt: i.state === "CLOSED" ? iso(i.at) : null,
    author: user(i.author),
    labels: page(i.labels.map((name: string) => ({ name, color: "d73a4a", description: null }))),
    assignees: page(i.assignees.map(user)),
    viewerCanUpdate: true,
    viewerCanClose: true,
    viewerCanReopen: true,
    reactionGroups: groups(i.id),
    comments: page(i.comments.map((c: any) => comment(c, url("issues", i.number)))),
    closedByPullRequestsReferences: page(
      i.number === 12
        ? [
            {
              number: 1,
              title: "Bench change 1",
              url: url("pull", 1),
              state: "OPEN",
              isDraft: false,
              repository: { nameWithOwner: "bench/project" },
            },
          ]
        : [],
    ),
    timelineItems: {
      nodes: [
        {
          __typename: "LabeledEvent",
          id: "LE_1",
          createdAt: iso(born - 5000),
          actor: user("kanako"),
          label: { name: "bug" },
        },
      ],
    },
  });
  const numberOf = (id: string) => Number(/PR_bench_(\d+)/.exec(id)?.[1] ?? 0);
  const findComment = (id: string) => {
    for (const [n, v] of prs) {
      for (const c of [...v.comments, ...v.threads.flatMap((t: any) => t.comments)])
        if (c.id === id) return { n, c };
    }
  };
  const threadOf = (id: string) => {
    for (const [n, v] of prs) for (const t of v.threads) if (t.id === id) return { n, t };
  };
  const threads = (n: number) =>
    page(
      pr(n).threads.map((t: any) => ({
        ...t,
        comments: page(
          t.comments.map((c: any) => ({
            ...comment(c, url("pull", n)),
            pullRequestReview: { url: url("pull", n) },
          })),
        ),
      })),
    );
  const node = (n: number, base: any) => {
    const v = pr(n);
    const { commits, ...rest } = base;
    return {
      ...rest,
      commits,
      author: n === 1 ? user("kanako") : base.author,
      viewerDidAuthor: n !== 1,
      title: v.title ?? base.title,
      body: v.body ?? base.body,
      state: v.state ?? "OPEN",
      isDraft: v.draft ?? false,
      mergedAt: v.state === "MERGED" ? iso(Date.now()) : null,
      closedAt: v.state && v.state !== "OPEN" ? iso(Date.now()) : null,
      isMergeQueueEnabled: false,
      latestOpinionatedReviews: page([]),
      labels: {
        nodes: v.labels.map((name: string) => ({ name, color: "d73a4a", description: null })),
      },
      reviewRequests: {
        nodes: v.reviewers.map((login: string) => ({ requestedReviewer: user(login) })),
      },
      reviewDecision: v.decision ?? null,
      reviewThreads: threads(n),
      reviewDismissals: page([]),
      reactionGroups: groups(base.id),
      comments: page(v.comments.map((c: any) => comment(c, url("pull", n)))),
      reviews: page(v.reviews),
    };
  };
  return {
    node,
    pr,
    comments: (n: number) => pr(n).comments.map((c: any) => comment(c, url("pull", n))),
    reviews: (n: number) => pr(n).reviews,
    viewed: (n: number, path: string) => (pr(n).viewed.has(path) ? "VIEWED" : "UNVIEWED"),
    answer(
      op: string,
      v: (name: string) => any,
      single: any,
      settings: any,
      nodes: (n: number) => any,
    ): Record<string, unknown> | undefined {
      const acted = (n: number, key: string, change: any) => {
        Object.assign(pr(n), change);
        return { [key]: { pullRequest: nodes(n) } };
      };
      switch (op) {
        case "PullRequestBaseMergeRules":
          return { repository: { ...settings, ref: null } };
        // `gh auth status` asks this and the address without a path.
        case "UserCurrent":
          return { viewer: user(me) };
        case "PullRequestSchema":
          return { __type: { name: "MergeQueue" } };
        case "ReviewThreads":
        case "PullRequestConversation":
        case "PullRequestPreview":
        case "PullRequestOverview":
        case "PullRequestNodeId":
        case "PullRequestMergeState":
        case "PullRequestActionState":
        case "PullRequestActionStateEnterprise":
        case "PullRequestChecks":
        case "ViewerPermissions":
        case "PullRequestWatchFingerprint":
        case "PullRequestMergeability":
        case "PullRequestSummaryWithStacks":
        case "PullRequestSourceBranch":
          return {
            viewer: { login: me },
            repository: { ...settings, nameWithOwner: "bench/project", pullRequest: single },
          };
        case "PullRequestSubject":
        case "SubjectPermissions": {
          const id = v("subjectId");
          const t = threadOf(id),
            c = findComment(id);
          const ref = { id: `PR_bench_${t?.n ?? c?.n}` };
          return {
            repository: { ...settings, pullRequest: single },
            node: t
              ? {
                  __typename: "PullRequestReviewThread",
                  id,
                  threadPullRequest: ref,
                  pullRequest: ref,
                }
              : c
                ? id.startsWith("PRRC")
                  ? {
                      __typename: "PullRequestReviewComment",
                      id,
                      reviewCommentPullRequest: ref,
                      pullRequest: ref,
                    }
                  : { __typename: "IssueComment", id, pullRequest: ref }
                : { __typename: "PullRequest", id },
          };
        }
        case "LabelCandidates":
        case "RepositoryLabels":
          return { repository: { labels: page(labels), pullRequest: single } };
        case "ReviewerCandidates":
          return { repository: { assignableUsers: page(people), pullRequest: single } };
        case "ReactorNames":
          return { nodes: [] };
        case "AddComment":
          pr(numberOf(v("subjectId"))).comments.push({
            id: next("IC_own"),
            body: v("body"),
            author: user(me),
            at: Date.now(),
          });
          return { addComment: { clientMutationId: null } };
        case "AddReaction":
          reactions.set(
            v("subjectId"),
            (reactions.get(v("subjectId")) ?? new Set()).add(v("content")),
          );
          return { addReaction: { reaction: { content: v("content") } } };
        case "RemoveReaction":
          reactions.get(v("subjectId"))?.delete(v("content"));
          return { removeReaction: { reaction: { content: v("content") } } };
        case "AddReviewThreadReply": {
          const id = next("PRRC");
          threadOf(v("threadId"))!.t.comments.push({
            id,
            body: v("body"),
            author: user(me),
            at: Date.now(),
          });
          return { addPullRequestReviewThreadReply: { comment: { id } } };
        }
        case "ResolveReviewThread":
          threadOf(v("threadId"))!.t.isResolved = true;
          return { resolveReviewThread: { thread: { isResolved: true } } };
        case "UnresolveReviewThread":
          threadOf(v("threadId"))!.t.isResolved = false;
          return { unresolveReviewThread: { thread: { isResolved: false } } };
        case "UpdateIssueComment":
        case "UpdateReviewComment": {
          const c = findComment(v("commentId"))!.c;
          c.body = v("body");
          c.edited = true;
          return op === "UpdateIssueComment"
            ? { updateIssueComment: { issueComment: { id: c.id } } }
            : { updatePullRequestReviewComment: { pullRequestReviewComment: { id: c.id } } };
        }
        case "SetFileViewed": {
          const s = pr(numberOf(v("pullRequestId"))).viewed;
          if (v("viewed")) s.add(v("path"));
          else s.delete(v("path"));
          return v("viewed")
            ? { markFileAsViewed: { clientMutationId: null } }
            : { unmarkFileAsViewed: { clientMutationId: null } };
        }
        case "MergePullRequest":
          return acted(numberOf(v("input").pullRequestId), "mergePullRequest", {
            state: "MERGED",
            method: v("input").mergeMethod,
          });
        case "ClosePullRequest":
          return acted(numberOf(v("pullRequestId")), "closePullRequest", { state: "CLOSED" });
        case "ReopenPullRequest":
          return acted(numberOf(v("pullRequestId")), "reopenPullRequest", { state: "OPEN" });
        case "MarkPullRequestReadyForReview":
          return acted(numberOf(v("pullRequestId")), "markPullRequestReadyForReview", {
            draft: false,
          });
        case "ConvertPullRequestToDraft":
          return acted(numberOf(v("pullRequestId")), "convertPullRequestToDraft", { draft: true });
        case "IssueViewer":
          return { viewer: { login: me } };
        case "IssueSearch":
        case "IssueSearchWithStatus": {
          const q = String(v("q"));
          return {
            search: page(
              [...issues.values()]
                .filter(
                  (i) =>
                    ((!q.includes("is:open") && !q.includes("state:open")) || i.state === "OPEN") &&
                    ((!q.includes("is:closed") && !q.includes("state:closed")) ||
                      i.state === "CLOSED") &&
                    (!/assignee:/.test(q) || i.assignees.includes(me)) &&
                    (!/Larger/.test(q) || i.title.includes("Larger")),
                )
                .map(issueNode),
            ),
          };
        }
        case "LinkedIssue":
        case "IssueDetail":
        case "IssueNodeId":
        case "IssueLinkMetadata":
        case "IssueMentions":
        case "IssueCollections": {
          const i = issues.get(v("number"));
          return {
            viewer: { login: me },
            repository: { viewerPermission: "ADMIN", issue: i ? issueNode(i) : null },
          };
        }
        case "IssueCandidates":
          return { repository: { labels: page(labels), assignableUsers: page(people) } };
        case "IssueTemplates":
          return {
            repository: {
              templateDirectory: null,
              issueTemplates: [
                {
                  filename: "bug.md",
                  name: "Bug",
                  about: "Broken",
                  title: "Bug: ",
                  body: "What happened?",
                  assignees: { nodes: [] },
                  labels: { nodes: [{ name: "bug" }] },
                },
              ],
            },
          };
        default:
          return undefined;
      }
    },
    /** In GitHub's form, or undefined where stacks are not known. */
    stacks(n: number, all: ReadonlyArray<{ readonly title?: string; readonly oid: string }>) {
      if (stack.length === 0) return undefined;
      // 0: the stack itself was asked for.
      if (n !== 0 && !stack.includes(n)) return [];
      return [
        {
          number: 1,
          url: url("pull", stack[0]!),
          base: "main",
          pull_requests: stack.map((at) => ({
            number: at,
            title: pr(at).title ?? `Layer #${at}`,
            draft: pr(at).draft === true,
            state: pr(at).state === undefined || pr(at).state === "OPEN" ? "open" : "closed",
            merged_at: pr(at).state === "MERGED" ? iso(Date.now()) : null,
            head: { ref: `layer-${at}`, sha: all[at - 1]!.oid },
          })),
        },
      ];
    },
    rest(method: string, path: string, body: any): { status: number; body: unknown } | undefined {
      const m = /^repos\/bench\/project\/(pulls|issues)(?:\/(\d+))?(?:\/(.+))?$/.exec(path);
      if (!m) return undefined;
      const n = Number(m[2]);
      const ok = (value: unknown) => ({ status: 200, body: value });
      if (m[1] === "pulls" && m[3] === "merge-async") {
        for (const at of stack.slice(0, stack.indexOf(n) + 1))
          Object.assign(pr(at), { state: "MERGED", method: body.merge_method });
        return ok({ status: "merged", details: {} });
      }
      if (m[1] === "pulls" && m[3] === "requested_reviewers") {
        const s = new Set<string>(pr(n).reviewers);
        for (const r of body.reviewers ?? []) method === "POST" ? s.add(r) : s.delete(r);
        pr(n).reviewers = [...s];
        return ok({});
      }
      if (m[1] === "pulls" && m[3] === "reviews") {
        const v = pr(n);
        v.lastReview = body;
        const id = next("PRR");
        v.reviews.push({
          id,
          body: body.body ?? "",
          state:
            body.event === "APPROVE"
              ? "APPROVED"
              : body.event === "REQUEST_CHANGES"
                ? "CHANGES_REQUESTED"
                : "COMMENTED",
          submittedAt: iso(Date.now()),
          lastEditedAt: null,
          url: url("pull", n),
          isMinimized: false,
          author: user(me),
          reactionGroups: [],
        });
        v.decision = body.event === "APPROVE" ? "APPROVED" : v.decision;
        for (const c of body.comments ?? [])
          v.threads.push({
            id: next("PRRT"),
            isResolved: false,
            isOutdated: false,
            path: c.path,
            line: c.line,
            diffSide: c.side,
            comments: [{ id: next("PRRC"), author: user(me), body: c.body, at: Date.now() }],
          });
        return ok({ id: 1 });
      }
      if (m[1] === "pulls" && method === "PATCH") {
        if (body.title !== undefined) pr(n).title = body.title;
        if (body.body !== undefined) pr(n).body = body.body;
        return ok({ number: n });
      }
      if (m[1] === "issues" && m[3]?.startsWith("labels") && prs.has(n) && !issues.has(n)) {
        const s = new Set<string>(pr(n).labels);
        if (method === "POST") for (const l of body.labels) s.add(l);
        else s.delete(decodeURIComponent(m[3].slice(7)));
        pr(n).labels = [...s];
        return ok([]);
      }
      if (m[1] === "issues" && !m[2] && method === "POST") {
        const i = addIssue(
          100 + issues.size,
          body.title,
          body.body ?? "",
          body.labels ?? [],
          body.assignees ?? [],
          me,
        );
        return { status: 201, body: { number: i.number, html_url: url("issues", i.number) } };
      }
      const i = issues.get(n);
      if (m[1] === "issues" && i) {
        if (m[3] === "comments" && method === "POST") {
          i.comments.push({
            id: next("IC_issue"),
            body: body.body,
            author: user(me),
            at: Date.now(),
          });
          return { status: 201, body: {} };
        }
        if (!m[3] && method === "PATCH") {
          for (const k of ["title", "body", "labels", "assignees"])
            if (body[k] !== undefined) i[k] = body[k];
          if (body.state) {
            i.state = body.state.toUpperCase();
            i.stateReason = body.state_reason?.toUpperCase() ?? null;
          }
          i.at = Date.now();
          return ok({
            number: n,
            labels: i.labels.map((name: string) => ({ name })),
            assignees: i.assignees.map((login: string) => ({ login })),
          });
        }
      }
      return undefined;
    },
  };
}
