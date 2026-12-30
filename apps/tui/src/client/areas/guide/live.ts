/** Reads the guide of a pull request, asks again while an agent writes one, and cuts its excerpts out of the diff. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import {
  excerptRows,
  fileDiffRows,
  guideDiffFiles,
  letterStopNotes,
  reviewGuideState,
  rowsToPatch,
} from "@t3tools/client-runtime/review-guide-tour";
import type { PullRequestDiffResult } from "@t3tools/contracts/pullRequest";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestReviewGuide } from "@t3tools/contracts/pullRequestReviewGuide";
import {
  isProviderAvailable,
  isProviderCheckoutInvestigationCapable,
  isProviderTextGenerationCapable,
  type ServerConfig,
  type ServerProvider,
} from "@t3tools/contracts/server";
import { resolveReviewGuideModelSelection } from "@t3tools/shared/serverSettings";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Answer, askQuery, type Asker } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { modelLabel } from "../../models.ts";
import { createSignal, keep } from "../../signal.ts";
import type { GuideArea, GuideStop, ReviewGuideState } from "./types.ts";

/** T3 sends no word when a guide is ready. The web app asks as often. */
const ASK_AGAIN_MS = 5_000;
/** As many as a page of a pull request reads. */
const DIFF_PAGES = 30;
const OFF =
  "Review guides are off on this machine. Turn them on in the settings under source control.";
const UNREADABLE = "The review guide could not be read.";

/** T3 puts what the agent left out into a last stop of its own. Here the page says that itself, of all files there are now. */
const isLeftOver = ({ title, summary }: PullRequestReviewGuide["stops"][number]) =>
  title === "Other files" && summary === "Changed files the tour does not otherwise cover.";

/** Whose agent is there, signed in and able to look around in a checkout. T3 takes another one when the chosen is not. */
const isReady = (provider: ServerProvider): boolean =>
  provider.enabled &&
  provider.installed &&
  provider.status !== "error" &&
  provider.auth.status !== "unauthenticated" &&
  isProviderAvailable(provider) &&
  isProviderTextGenerationCapable(provider) &&
  isProviderCheckoutInvestigationCapable(provider);

function writerOf(
  { settings, providers }: ServerConfig,
  projectId: ProjectId,
): Pick<ReviewGuideState, "writer" | "noWriter"> {
  const selection = resolveReviewGuideModelSelection(settings, providers, projectId);
  const chosen = providers.find(({ instanceId }) => instanceId === selection.instanceId);
  if (chosen === undefined || isReady(chosen))
    return { writer: modelLabel(providers, selection), noWriter: null };
  return {
    writer: null,
    noWriter: providers.some(isReady)
      ? null
      : `No agent is ready that could write one. ${chosen.displayName ?? chosen.driver} is ${chosen.installed ? "not signed in or does not answer" : "not installed"}.`,
  };
}

const stopsOf = (guide: PullRequestReviewGuide): ReadonlyArray<GuideStop> =>
  guide.stops
    .filter((stop, index, all) => index < all.length - 1 || !isLeftOver(stop))
    .map((stop) => ({
      title: stop.title,
      summary: stop.summary,
      attention: stop.attention,
      excerpts: stop.excerpts,
      files: stop.files.map(({ path, note }) => ({ path, note: note?.trim() || null })),
      notes: letterStopNotes(stop).lettered.map(({ marker, note }) => ({
        mark: marker,
        path: note.path,
        line: note.line,
        title: note.title,
        text: note.body,
      })),
      questions: stop.questions,
    }));

export function createGuides(services: Asker): GuideArea {
  const { atoms, registry, hostLabel } = services;
  const { pullRequests } = atoms;
  return {
    reviewGuide: ({ environmentId, projectId, host, repository, number }) => {
      const reference = { projectId, host, repository, number };
      const guideAtom = pullRequests.reviewGuide({ environmentId, input: reference });
      const configAtom = atoms.server.configValueAtom(environmentId);
      const canWriteAtom = pullRequests.generateReviewGuide.permissionAtom(environmentId);
      const now = Atom.make((get) => {
        const config = get(configAtom);
        // Asking a machine that writes none would only cost it a question to the forge.
        const off = config !== null && !config.settings.reviewGuidesEnabled;
        return { config, off, canWrite: get(canWriteAtom), read: off ? null : get(guideAtom) };
      });
      const state = createSignal<ReviewGuideState>({
        loading: true,
        problem: null,
        unavailable: null,
        guide: null,
        writingSince: null,
        failed: null,
        failedAt: null,
        canWrite: false,
        writer: null,
        noWriter: null,
      });
      let saved: PullRequestReviewGuide | null = null;
      let stops: ReadonlyArray<GuideStop> = [];
      let timer: ReturnType<typeof setTimeout> | null = null;
      const askAgain = () => {
        timer = null;
        const { read } = registry.get(now);
        // Asking again would stop a question that is still on its way.
        if (read?.waiting) timer = setTimeout(askAgain, ASK_AGAIN_MS);
        else registry.refresh(guideAtom);
      };
      const show = () => {
        const { config, off, canWrite, read } = registry.get(now);
        const answer = read && Option.getOrNull(AsyncResult.value(read));
        const { guide, running, stale, failure: failed } = reviewGuideState(answer);
        const broken = read?._tag === "Failure" ? read.cause : null;
        const run = answer?.run;
        // An old answer cannot say that somebody still writes.
        const writing = running && broken === null && run?._tag === "Running";
        if (guide !== saved) {
          saved = guide;
          stops = guide ? stopsOf(guide) : [];
        }
        state.set(
          keep(state.get(), {
            loading: !off && answer === null && broken === null,
            problem: broken
              ? errorSentence(Cause.squash(broken), hostLabel(environmentId), UNREADABLE)
              : null,
            unavailable: off ? OFF : null,
            guide: guide && {
              headSha: guide.headSha,
              at: Date.parse(guide.generatedAt),
              modelLabel: modelLabel(config?.providers ?? [], guide.modelSelection),
              stale,
              stops,
            },
            writingSince: writing ? Date.parse(run.startedAt) : null,
            failed: writing ? null : failed,
            failedAt: !writing && run?._tag === "Failed" ? Date.parse(run.failedAt) : null,
            canWrite: canWrite && !off,
            ...(config ? writerOf(config, projectId) : { writer: null, noWriter: null }),
          }),
        );
        if (writing) timer ??= setTimeout(askAgain, ASK_AGAIN_MS);
        else if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      };
      let closed = false;
      const stop = registry.subscribe(
        now,
        () =>
          queueMicrotask(() => {
            if (!closed) show();
          }),
        { immediate: true },
      );
      show();
      return {
        get: state.get,
        subscribe: state.subscribe,
        write: async () => {
          const started = await act(
            services,
            pullRequests.generateReviewGuide,
            environmentId,
            reference,
            "The guide could not be started. Check its model in the settings under source control.",
          );
          // One that fails at once would otherwise never have been seen at work.
          if (started.ok && !closed) registry.refresh(guideAtom);
          return started;
        },
        excerpt: async (stopIndex, excerptIndex) => {
          const guide = saved;
          const wanted = guide?.stops[stopIndex]?.excerpts[excerptIndex];
          if (!guide || !wanted) return failure("The guide changed. Read this stop again.");
          let file: ReturnType<ReturnType<typeof guideDiffFiles>["get"]>;
          let cursor: string | null = null;
          // One file alone would do, but a forge refuses that for a large change. Pages are kept, so the next one is quick.
          for (let page = 0; page < DIFF_PAGES && file === undefined; page += 1) {
            const read: Answer<PullRequestDiffResult> = await askQuery(
              services,
              pullRequests.diff({
                environmentId,
                // Lines of another push would be other code.
                input: { ...reference, cacheHeadSha: guide.headSha, ...(cursor ? { cursor } : {}) },
              }),
              environmentId,
              "This code could not be read.",
            );
            if (!read.ok) return read;
            file = guideDiffFiles([{ result: read.value }]).get(wanted.path);
            cursor = read.value.nextCursor;
            if (cursor === null) break;
          }
          const rows = file ? excerptRows(fileDiffRows(file), wanted) : [];
          return file && rows.length > 0
            ? { ok: true, text: rowsToPatch(file.name, file.prevName ?? file.name, rows) }
            : failure("These lines are not in the diff any more.");
        },
        refresh: () => registry.refresh(guideAtom),
        close: () => {
          closed = true;
          stop();
          if (timer !== null) clearTimeout(timer);
        },
      };
    },
  };
}
