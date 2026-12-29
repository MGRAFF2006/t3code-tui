/** Diffs from T3's snapshots of each turn and from Git. The file list comes first, patches follow file by file. */
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import {
  CHECKPOINT_DIFF_TRUNCATED_MARKER,
  type OrchestrationGetTurnDiffResult,
} from "@t3tools/contracts/checkpointDiff";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { ReviewDiffChangeType, ReviewDiffPreviewSource } from "@t3tools/contracts/review";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { type Answer, type Asker, ask } from "../../ask.ts";
import { failure } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { ThreadRef } from "../../types.ts";
import { splitPatch } from "./patch.ts";
import type { Diff, DiffArea, DiffFile, DiffSource, DiffState } from "./types.ts";

const UNREADABLE = "The changes could not be read.";
const NO_FOLDER = "This thread has no folder on that machine any more.";
const MISSING = "T3 has no snapshot of this turn, so its changes are unknown.";

type Patch = Awaited<ReturnType<Diff["patch"]>>;
interface Loaded {
  readonly files: ReadonlyArray<DiffFile>;
  readonly base: string | null;
  readonly truncated: boolean;
  readonly patch: (file: DiffFile) => Promise<Patch>;
}

const CHANGES: Readonly<Record<ReviewDiffChangeType, DiffFile["change"]>> = {
  change: "changed",
  "rename-pure": "renamed",
  "rename-changed": "renamed",
  new: "added",
  deleted: "deleted",
};

/** A snapshot diff arrives whole. */
function fromSnapshot(result: OrchestrationGetTurnDiffResult): Loaded {
  const texts = new Map<string, string>();
  let truncated = false;
  const files = [
    { name: null, diff: result.diff },
    ...(result.repositories ?? []).map(({ name, diff }) => ({ name, diff })),
  ].flatMap(({ name: repository, diff }) => {
    const cut = diff.endsWith(CHECKPOINT_DIFF_TRUNCATED_MARKER);
    truncated ||= cut;
    return splitPatch(cut ? diff.slice(0, -CHECKPOINT_DIFF_TRUNCATED_MARKER.length) : diff).map(
      ({ text, ...file }): DiffFile => {
        const id = `${repository ?? ""}:${file.path}`;
        texts.set(id, text);
        return { ...file, id, repository };
      },
    );
  });
  return {
    files,
    base: null,
    truncated,
    patch: async ({ id }) => ({ ok: true, text: texts.get(id) ?? "" }),
  };
}

export function createDiffs(services: Asker): DiffArea {
  const { atoms, registry } = services;

  const folder = ({ environmentId, threadId }: ThreadRef): string | null => {
    const shell = registry.get(atoms.threadShells.threadShellAtom({ environmentId, threadId }));
    if (shell === null) return null;
    return (
      shell.worktreePath ??
      registry.get(atoms.projects.projectAtom({ environmentId, projectId: shell.projectId }))
        ?.workspaceRoot ??
      null
    );
  };

  const snapshots = async (
    ref: ThreadRef,
    projection: OrchestrationV2ThreadProjection | null,
    runId: RunId | null,
    ignoreWhitespace: boolean,
  ): Promise<Answer<Loaded>> => {
    const { environmentId, threadId } = ref;
    const summaries = projection ? deriveThreadCheckpointSummaries(projection) : [];
    if (runId === null && summaries.length === 0)
      return { ok: true, value: { ...fromSnapshot({ diff: "" } as never) } };
    const turn =
      runId === null
        ? Math.max(...summaries.map((summary) => summary.checkpointTurnCount))
        : summaries.find((summary) => summary.runId === runId)?.checkpointTurnCount;
    if (turn === undefined) return failure(MISSING);
    const options = ignoreWhitespace ? { ignoreWhitespace } : {};
    const result = await (runId === null
      ? ask(
          services,
          atoms.threadDiff,
          environmentId,
          { threadId, toTurnCount: turn, ...options },
          UNREADABLE,
        )
      : ask(
          services,
          atoms.turnDiff,
          environmentId,
          { threadId, fromTurnCount: Math.max(0, turn - 1), toTurnCount: turn, ...options },
          UNREADABLE,
        ));
    return result.ok ? { ok: true, value: fromSnapshot(result.value) } : result;
  };

  const git = async (
    ref: ThreadRef,
    source: Extract<DiffSource, { kind: "working" | "branch" | "commit" }>,
    ignoreWhitespace: boolean,
  ): Promise<Answer<Loaded>> => {
    const cwd = folder(ref);
    if (cwd === null) return failure(NO_FOLDER);
    const kind =
      source.kind === "working"
        ? "working-tree"
        : source.kind === "branch"
          ? "branch-range"
          : "commit";
    const request = {
      cwd,
      ignoreWhitespace,
      ...(source.kind === "working" ? { sourceKind: "working-tree" as const } : {}),
      ...(source.kind === "branch" ? { sourceKind: "branch-range" as const } : {}),
      ...(source.kind === "branch" && source.base !== null ? { baseRef: source.base } : {}),
      ...(source.kind === "commit" ? { commitSha: source.sha } : {}),
    };
    const pick = (sources: ReadonlyArray<ReviewDiffPreviewSource>) =>
      sources.find((candidate) => candidate.kind === kind);
    const listed = await ask(
      services,
      atoms.diffPreview,
      ref.environmentId,
      { ...request, metadataOnly: true },
      UNREADABLE,
    );
    if (!listed.ok) return listed;
    const found = pick(listed.value.sources);
    // Without metadata the server answered with the whole patch, as older ones do.
    const whole = found?.files === undefined || found.patchesDeferred !== true;
    const parts = whole ? splitPatch(found?.diff ?? "") : [];
    const texts = new Map(parts.map((part) => [part.path, part.text]));
    const files: ReadonlyArray<DiffFile> =
      found?.files === undefined
        ? parts.map(({ text: _text, ...file }) => ({ ...file, id: file.path, repository: null }))
        : found.files.map((file) => ({
            id: file.path,
            repository: null,
            path: file.path,
            previousPath: file.previousPath,
            change:
              CHANGES[
                file.changeType ?? (file.previousPath === null ? "change" : "rename-changed")
              ],
            additions: file.additions,
            deletions: file.deletions,
          }));
    const types = new Map(found?.files?.map((file) => [file.path, file.changeType]));
    return {
      ok: true,
      value: {
        files,
        base: found?.baseRef ?? null,
        truncated: found?.truncated ?? false,
        patch: async (file) => {
          const known = texts.get(file.path);
          if (known !== undefined) return { ok: true, text: known };
          const changeType = types.get(file.path);
          const read = await ask(
            services,
            atoms.diffPreview,
            ref.environmentId,
            {
              ...request,
              ...(found?.mergeBase === undefined ? {} : { mergeBase: found.mergeBase }),
              file: {
                path: file.path,
                previousPath: file.previousPath,
                sourceKind: kind,
                ...(changeType === undefined ? {} : { changeType }),
              },
            },
            UNREADABLE,
          );
          if (!read.ok) return read;
          const text = pick(read.value.sources)?.diff ?? "";
          texts.set(file.path, text);
          return { ok: true, text };
        },
      },
    };
  };

  return {
    diff: (ref, source, options): Diff => {
      const ignoreWhitespace = options?.ignoreWhitespace === true;
      const state = createSignal<DiffState>({
        source,
        files: [],
        base: null,
        loading: true,
        truncated: false,
        problem: null,
      });
      const threadAtom = atoms.threads.stateAtom(ref.environmentId, ref.threadId);
      const usesSnapshots = source.kind === "turn" || source.kind === "thread";
      // Which turns there are comes from the thread itself, also when no one has it open.
      const release = usesSnapshots ? registry.mount(threadAtom) : () => {};
      const projection = () =>
        Option.getOrNull(
          AsyncResult.match(registry.get(threadAtom), {
            onInitial: () => Option.none<OrchestrationV2ThreadProjection>(),
            onFailure: () => Option.none<OrchestrationV2ThreadProjection>(),
            onSuccess: ({ value }) => value.data,
          }),
        );
      let loaded: Loaded | null = null;
      let turn = 0;
      let stopWaiting = () => {};
      const load = async () => {
        turn += 1;
        const mine = turn;
        stopWaiting();
        state.set(keep(state.get(), { ...state.get(), loading: true }));
        if (usesSnapshots && projection() === null) {
          stopWaiting = registry.subscribe(threadAtom, () => {
            if (projection() === null) return;
            stopWaiting();
            void load();
          });
          return;
        }
        const result =
          source.kind === "turn" || source.kind === "thread"
            ? await snapshots(
                ref,
                projection(),
                source.kind === "turn" ? source.runId : null,
                ignoreWhitespace,
              )
            : await git(ref, source, ignoreWhitespace);
        if (mine !== turn) return;
        if (!result.ok) {
          state.set({ ...state.get(), loading: false, problem: result.message });
          return;
        }
        loaded = result.value;
        const { files, base, truncated } = result.value;
        state.set({
          source,
          files: keepRows(state.get().files, files, (file) => file.id),
          base,
          loading: false,
          truncated,
          problem: null,
        });
      };
      void load();
      return {
        get: state.get,
        subscribe: state.subscribe,
        patch: async (fileId) => {
          const file = loaded?.files.find((candidate) => candidate.id === fileId);
          return loaded && file
            ? loaded.patch(file)
            : failure("This file is not in the diff any more.");
        },
        refresh: () => void load(),
        close: () => {
          turn += 1;
          stopWaiting();
          release();
        },
      };
    },
    commits: async (ref, base) => {
      const cwd = folder(ref);
      if (cwd === null) return failure(NO_FOLDER);
      const result = await ask(
        services,
        atoms.branchCommits,
        ref.environmentId,
        { cwd, ...(base === undefined ? {} : { baseRef: base }) },
        "The commits of this branch could not be read.",
      );
      return result.ok
        ? {
            ok: true,
            commits: result.value.commits.map(({ sha, subject, committedAt }) => ({
              sha,
              subject,
              committedAt: Date.parse(committedAt),
            })),
          }
        : result;
    },
  };
}
