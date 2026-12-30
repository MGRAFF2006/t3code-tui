/** One pull request, through the forge account of the machine that has the project. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import {
  pullRequestChecksRefreshIntervalMs,
  resolvePullRequestDetailChecks,
} from "@t3tools/client-runtime/pull-request-checks";
import type {
  PullRequestDiffResult,
  PullRequestRef as Reference,
} from "@t3tools/contracts/pullRequest";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Answer, type Asker, ask, askQuery } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import { createDiff, type Loaded } from "../diffs/handle.ts";
import { splitPatch } from "../diffs/patch.ts";
import type { DiffFile } from "../diffs/types.ts";
import type { Failure } from "../../types.ts";
import { openLists } from "../paged-list.ts";
import { openPullRequestList } from "./list.ts";
import { pullRequestDetails } from "./rows.ts";
import { headsOf, isSameMerge, stackOf } from "./stack.ts";
import type {
  PullRequest,
  PullRequestArea,
  PullRequestRef,
  PullRequestState,
  Stack,
} from "./types.ts";

const UNREADABLE = "This pull request could not be read.";
const STACK_UNREAD = "The forge did not say whether it stands on others, so nothing was merged.";
const NOT_DONE = "The forge did not do this.";
/** The forge hands out a large change in pages. More than this nobody reads here. */
const DIFF_PAGES = 30;
const LATE_MS = 5_000;
/** T3's words for a merge of commits that are not the newest any more. */
const HEAD_MOVED = /\bThe head is now\b/u;
/** GitHub names no reason. */
const NOT_OPENED = /Could not open the pull request/u;

const referenceOf = ({ projectId, host, repository, number }: PullRequestRef): Reference => ({
  projectId,
  host,
  repository,
  number,
});

export function createPullRequests(services: Asker): PullRequestArea {
  const { atoms, registry, hostLabel } = services;
  const { pullRequests } = atoms;
  const lists = openLists();
  /** The server answers from memory for a minute. Whoever asks again wants what the forge has now. */
  const forget = (ref: PullRequestRef) =>
    act(
      services,
      pullRequests.invalidate,
      ref.environmentId,
      { reference: referenceOf(ref) },
      NOT_DONE,
    );
  /** The newest commit whose changes were read last, for each pull request. */
  const readHeads = new Map<string, string>();

  const pullRequest = (ref: PullRequestRef): PullRequest => {
    const { environmentId } = ref;
    const reference = referenceOf(ref);
    const target = { environmentId, input: reference };
    const detailAtom = pullRequests.detail(target);
    const activityAtom = pullRequests.activity(target);
    const checksAtom = pullRequests.checks(target);
    const threadsAtom = pullRequests.linkedThreads(target);
    const stackAtom = atoms.pullRequestStack(target);

    const detailNow = Atom.make((get) => {
      const detail = get(detailAtom);
      const checks = get(checksAtom);
      const activity = get(activityAtom);
      const known = Option.getOrNull(AsyncResult.value(detail));
      return {
        // A forge without stacks is not asked for one.
        stack:
          known?.capabilities.stacks === true
            ? Option.getOrNull(AsyncResult.value(get(stackAtom)))
            : null,
        detail: resolvePullRequestDetailChecks(
          known,
          Option.getOrNull(AsyncResult.value(checks)),
          true,
        ),
        activity: Option.getOrNull(AsyncResult.value(activity)),
        threads: Option.getOrNull(AsyncResult.value(get(threadsAtom)))?.threads ?? [],
        failed: detail._tag === "Failure" ? detail.cause : null,
        silent: activity._tag === "Failure" ? activity.cause : null,
        waiting: detail.waiting || activity.waiting,
      };
    });
    const state = createSignal<PullRequestState>({
      ref,
      loading: true,
      problem: null,
      details: null,
      threads: [],
      stack: null,
    });
    let read: string | null = null;
    const show = () => {
      const { detail, activity, threads, stack, failed, silent, waiting } = registry.get(detailNow);
      state.set(
        keep(state.get(), {
          ref,
          loading: detail === null && failed === null ? true : waiting,
          problem: failed
            ? errorSentence(Cause.squash(failed), hostLabel(environmentId), UNREADABLE)
            : silent
              ? errorSentence(
                  Cause.squash(silent),
                  hostLabel(environmentId),
                  "The commits and the discussion could not be read.",
                )
              : null,
          details: detail && pullRequestDetails(detail, activity),
          threads: threads
            .filter(({ archivedAt }) => archivedAt === null)
            .map(({ id, title, settled }) => ({
              ref: { environmentId, threadId: id },
              title,
              settled: settled === true,
            })),
          stack: stack && stackOf(stack, ref.number, detail?.capabilities.stackActions === true),
        }),
      );
    };
    /** Nothing asks for the discussion again by itself. A newer date means somebody wrote or pushed. */
    const follow = () => {
      const now = registry.get(detailNow);
      const date = now.detail?.updatedAt ?? null;
      if (date === null || date === read || now.waiting) return;
      if (read !== null) registry.refresh(activityAtom);
      read = date;
    };
    const stop = registry.subscribe(
      detailNow,
      () =>
        queueMicrotask(() => {
          show();
          follow();
        }),
      { immediate: true },
    );
    show();
    // Running checks end without a word from the forge.
    let timer: ReturnType<typeof setTimeout>;
    const watchChecks = () => {
      const { detail } = registry.get(detailNow);
      timer = setTimeout(
        () => {
          if (registry.get(detailNow).detail?.state === "open") registry.refresh(checksAtom);
          watchChecks();
        },
        pullRequestChecksRefreshIntervalMs(detail?.checks ?? []),
      );
    };
    watchChecks();

    let late: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      registry.refresh(detailAtom);
      registry.refresh(activityAtom);
      registry.refresh(checksAtom);
      registry.refresh(threadsAtom);
      if (registry.get(detailNow).detail?.capabilities.stacks) registry.refresh(stackAtom);
    };
    /** Runs a change and reads again what it touched. */
    const change = async (work: ReturnType<typeof act>) => {
      const result = await work;
      if (result.ok) refresh();
      return result;
    };
    /** The same for what a list shows as well. */
    const changeRow = async (work: ReturnType<typeof act>) => {
      const result = await change(work);
      if (result.ok) lists.reread();
      return result;
    };
    const headSha = () => registry.get(detailNow).detail?.headSha;
    const stackNow: PullRequest["stack"] = async () => {
      const capabilities = registry.get(detailNow).detail?.capabilities;
      if (capabilities?.stacks !== true) return { ok: true, stack: null };
      // The server would answer from memory, and what was put below it since would be missing.
      const forgotten = await forget(ref);
      if (!forgotten.ok) return forgotten;
      registry.refresh(stackAtom);
      const found = await askQuery(services, stackAtom, environmentId, STACK_UNREAD);
      if (!found.ok) return found;
      // What was saved on this machine is no answer to what a merge takes along.
      if (!registry.get(atoms.pullRequestStack.answered(target))) return failure(STACK_UNREAD);
      const { value } = found;
      return {
        ok: true,
        stack: value && stackOf(value, ref.number, capabilities.stackActions === true),
      };
    };
    /** Some forges merge what is below a layer along with it, so nobody does that without having seen it. */
    const otherStack = async (seen: Stack | null | undefined): Promise<Failure | null> => {
      // GitHub compares every commit itself.
      if (seen?.asOne) return null;
      const now = await stackNow();
      if (!now.ok) return now;
      const isSeen = seen && now.stack ? isSameMerge(seen, now.stack) : !seen && !now.stack;
      return isSeen
        ? null
        : failure(
            "What would be merged with it changed, so nothing was merged. Ask again to see it.",
          );
    };

    return {
      get: state.get,
      subscribe: state.subscribe,
      act: async (action, { headSha: decided, stack, ...options } = {}) => {
        const isMerge = action === "merge" || action === "enable-auto-merge";
        const other = isMerge ? await otherStack(stack) : null;
        if (other) return other;
        const inStack = stack?.asOne === true && isMerge;
        const sha = decided ?? headSha();
        const acted = changeRow(
          act(
            services,
            pullRequests.runAction,
            environmentId,
            {
              ...reference,
              action,
              ...options,
              ...(inStack ? { stackNumber: stack.number, expectedStackHeads: headsOf(stack) } : {}),
              // Nobody merges what they have not seen.
              ...(action === "merge" && sha !== undefined ? { expectedHeadSha: sha } : {}),
            },
            NOT_DONE,
          ),
        );
        // The forge says yes first and pushes a moment later.
        if (action === "update-branch")
          void acted.then(({ ok }) => {
            if (ok) late = setTimeout(() => void forget(ref).then(refresh), LATE_MS);
          });
        return acted.then((result) => {
          if (!result.ok && action === "reopen" && NOT_OPENED.test(result.message))
            return failure(
              "The forge did not open it again. Most often its branch is gone there. Push the branch once more, or create a new pull request.",
            );
          if (result.ok || !HEAD_MOVED.test(result.message)) return result;
          void forget(ref).then(refresh);
          return failure(
            "Somebody pushed after this was read, so nothing was merged. Look at the new commits first.",
          );
        });
      },
      edit: ({ title, text }) =>
        changeRow(
          act(
            services,
            pullRequests.update,
            environmentId,
            {
              ...reference,
              ...(title === undefined ? {} : { title: title.trim() }),
              ...(text === undefined ? {} : { body: text }),
            },
            NOT_DONE,
          ),
        ),
      comment: (text) =>
        text.trim() === ""
          ? Promise.resolve(failure("Write a comment first."))
          : change(
              act(
                services,
                pullRequests.comment,
                environmentId,
                { ...reference, body: text },
                NOT_DONE,
              ),
            ),
      editRemark: (commentId, kind, text) =>
        text.trim() === ""
          ? Promise.resolve(failure("A comment cannot be empty."))
          : change(
              act(
                services,
                pullRequests.updateComment,
                environmentId,
                { ...reference, commentId, kind, body: text },
                NOT_DONE,
              ),
            ),
      reply: (threadId, text) =>
        text.trim() === ""
          ? Promise.resolve(failure("Write an answer first."))
          : change(
              act(
                services,
                pullRequests.replyToThread,
                environmentId,
                { ...reference, threadId, body: text },
                NOT_DONE,
              ),
            ),
      resolve: (threadId, resolved) =>
        change(
          act(
            services,
            pullRequests.setThreadResolution,
            environmentId,
            { ...reference, threadId, resolved },
            NOT_DONE,
          ),
        ),
      react: (subject, content, reacted) =>
        change(
          act(
            services,
            pullRequests.setReaction,
            environmentId,
            {
              ...reference,
              content,
              reacted,
              ...(subject === null ? {} : { subjectId: subject }),
            },
            NOT_DONE,
          ),
        ),
      review: ({ verdict, text, comments }) => {
        if (verdict !== "approve" && text.trim() === "" && comments.length === 0)
          return Promise.resolve(failure("Write something or comment on a line first."));
        const sha = headSha();
        return changeRow(
          act(
            services,
            pullRequests.submitReview,
            environmentId,
            {
              ...reference,
              verdict,
              body: text,
              comments: comments.map(({ path, previousPath, position, text: body }) => ({
                path,
                position,
                body,
                ...(previousPath === undefined ? {} : { oldPath: previousPath }),
              })),
              ...(sha === undefined ? {} : { expectedHeadSha: sha }),
            },
            NOT_DONE,
          ),
        );
      },
      labels: async () => {
        const found = await askQuery(
          services,
          pullRequests.labelCandidates(target),
          environmentId,
          "The labels could not be read.",
        );
        return found.ok
          ? {
              ok: true,
              choices: found.value.candidates.map(({ name, description, isApplied }) => ({
                id: name,
                label: name,
                detail: description,
                on: isApplied,
              })),
            }
          : found;
      },
      setLabel: (id, applied) =>
        changeRow(
          act(
            services,
            pullRequests.setLabels,
            environmentId,
            { ...reference, labels: [id], applied },
            NOT_DONE,
          ),
        ),
      reviewers: async (query = "") => {
        const found = await askQuery(
          services,
          query.trim() === ""
            ? pullRequests.reviewerCandidates(target)
            : pullRequests.reviewerSearch({
                environmentId,
                input: { ...reference, query: query.trim() },
              }),
          environmentId,
          "The reviewers could not be read.",
        );
        return found.ok
          ? {
              ok: true,
              choices: found.value.candidates.map(({ id, kind, login, name, isRequested }) => ({
                id: `${kind}:${id}`,
                label: login,
                detail: name,
                on: isRequested,
              })),
            }
          : found;
      },
      setReviewer: (id, requested) => {
        const kind = id.startsWith("team:") ? "team" : "user";
        return change(
          act(
            services,
            pullRequests.requestReviewers,
            environmentId,
            {
              ...reference,
              reviewers: [{ id: id.slice(id.indexOf(":") + 1), kind }],
              requested,
            },
            NOT_DONE,
          ),
        );
      },
      viewed: async () => {
        const found = await askQuery(
          services,
          pullRequests.filesViewed(target),
          environmentId,
          "What you have viewed could not be read.",
        );
        return found.ok
          ? {
              ok: true,
              paths: found.value.files.flatMap(({ path, state: mark }) =>
                mark === "viewed" ? [path] : [],
              ),
            }
          : found;
      },
      setViewed: async (path, viewed) => {
        const set = await act(
          services,
          pullRequests.setFilesViewed,
          environmentId,
          { ...reference, files: [{ path, viewed }] },
          NOT_DONE,
        );
        if (set.ok) registry.refresh(pullRequests.filesViewed(target));
        return set;
      },
      checkOut: async (where = "worktree") => {
        const project = registry.get(
          atoms.projects.projectAtom({ environmentId, projectId: ref.projectId }),
        );
        if (!project) return failure("This project is not on that machine any more.");
        const ready = await ask(
          services,
          atoms.requests.preparePullRequest,
          environmentId,
          {
            cwd: project.workspaceRoot,
            reference: registry.get(detailNow).detail?.url ?? String(ref.number),
            mode: where === "worktree" ? "worktree" : "local",
          },
          "The branch could not be checked out.",
        );
        if (!ready.ok)
          // T3 gives this case no reason of its own.
          return /already checked out in the main repo/u.test(ready.message)
            ? failure(
                "The project's own folder is on this branch already. Start the thread there, or switch it to another branch first.",
              )
            : ready;
        const { branch, worktreePath, isOnPullRequestHead } = ready.value;
        return {
          ok: true,
          branch,
          path: worktreePath ?? project.workspaceRoot,
          current: isOnPullRequestHead,
        };
      },
      stack: stackNow,
      artifacts: async (page) => {
        const sha = headSha();
        const found = await askQuery(
          services,
          pullRequests.artifacts({
            environmentId,
            input: { ...reference, page, ...(sha === undefined ? {} : { headSha: sha }) },
          }),
          environmentId,
          "The artifacts could not be read.",
        );
        if (!found.ok) return found;
        const { items, hasNextPage } = found.value;
        const url = registry.get(detailNow).detail?.url ?? "";
        return {
          ok: true,
          more: hasNextPage,
          artifacts: items.map(({ number, name, author, commitSha, markdown }) => ({
            name,
            author,
            sha: commitSha,
            text: markdown,
            // Only GitHub itself has a page for one.
            url: url.startsWith("https://github.com/") ? `${url}/artifacts/${number}` : null,
          })),
        };
      },
      refresh: () => void forget(ref).then(refresh),
      close: () => {
        clearTimeout(late);
        clearTimeout(timer);
        stop();
      },
    };
  };

  /** Reads page after page; the forge answers no diff of more than 300 files in one. */
  /** `round` goes up each time the same diff is read again. */
  const readDiff = async (
    ref: PullRequestRef,
    commit: string | undefined,
    round: number,
  ): Promise<Answer<Loaded>> => {
    const { environmentId } = ref;
    const reference = referenceOf(ref);
    const detailAtom = pullRequests.detail({ environmentId, input: reference });
    let head = Option.getOrNull(AsyncResult.value(registry.get(detailAtom)))?.headSha;
    if (commit === undefined) {
      if (head === undefined) {
        const detail = await askQuery(services, detailAtom, environmentId, UNREADABLE);
        if (!detail.ok) return detail;
        head = detail.value.headSha;
      }
      const key = JSON.stringify([environmentId, reference]);
      const before = readHeads.get(key);
      if (round > 0 || (before !== undefined && before !== head)) await forget(ref);
      if (head !== undefined) readHeads.set(key, head);
    }
    const input = {
      ...reference,
      ...(commit === undefined
        ? // Without it the changes of an earlier push come from this client's own memory.
          { cacheHeadSha: `${head ?? ""}${round > 0 ? `#${round}` : ""}` }
        : { commit }),
    };
    const files: Array<DiffFile> = [];
    const texts = new Map<string, string>();
    let truncated = false;
    let cursor: PullRequestDiffResult["nextCursor"] = null;
    for (let page = 0; page < DIFF_PAGES; page += 1) {
      const read: Answer<PullRequestDiffResult> = await askQuery(
        services,
        pullRequests.diff({ environmentId, input: { ...input, ...(cursor ? { cursor } : {}) } }),
        environmentId,
        "The changes could not be read.",
      );
      if (!read.ok) return read;
      const { patch, omittedFileStats = [] } = read.value;
      for (const { text, ...file } of splitPatch(patch)) {
        texts.set(file.path, text);
        files.push({ ...file, id: file.path, repository: null });
      }
      // Too large for the page, but it can be asked for on its own.
      for (const { path, additions, deletions } of omittedFileStats)
        if (!texts.has(path))
          files.push({
            id: path,
            repository: null,
            path,
            previousPath: null,
            change: "changed",
            additions,
            deletions,
          });
      truncated ||= read.value.truncated && omittedFileStats.length === 0;
      cursor = read.value.nextCursor;
      if (cursor === null) break;
    }
    return {
      ok: true,
      value: {
        files,
        base: null,
        truncated: truncated || cursor !== null,
        patch: async ({ path }) => {
          const known = texts.get(path);
          if (known !== undefined) return { ok: true, text: known };
          const read = await askQuery(
            services,
            pullRequests.diff({ environmentId, input: { ...input, path } }),
            environmentId,
            "This file could not be read.",
          );
          if (!read.ok) return read;
          texts.set(path, read.value.patch);
          return { ok: true, text: read.value.patch };
        },
      },
    };
  };

  return {
    pullRequests: (search) => lists.track(openPullRequestList(services, search)),
    pullRequest,
    pullRequestDiff: (ref, commit) => {
      let round = -1;
      return createDiff(
        commit === undefined
          ? { kind: "pull request", number: ref.number }
          : { kind: "commit", sha: commit },
        () => readDiff(ref, commit, (round += 1)),
      );
    },
  };
}
