/** A linked machine's thread, from the stream that the linking machine reads for this client. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import { linkedThreadFailure } from "@t3tools/client-runtime/linked-thread";
import { createPeerLinkEnvironmentAtoms } from "@t3tools/client-runtime/state/peerLinks";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { askQuery, type Asker } from "../../ask.ts";
import { detailText } from "../../detail.ts";
import { emptyThread } from "../../empty-thread.ts";
import { createEntries } from "../../entries.ts";
import { done, failure } from "../../errors.ts";
import { createFeed } from "../../feed.ts";
import { createSignal } from "../../signal.ts";
import type { OpenThread } from "../../types.ts";
import { liveRunsOf, threadControls } from "../../view.ts";
import type { LinkedArea, LinkedThread } from "./types.ts";

const FRAME_MS = 33;
const EARLIER_MS = 20_000;

export function createLinked(services: Asker): LinkedArea {
  const { atoms, registry, hostLabel } = services;
  const peers = createPeerLinkEnvironmentAtoms(atoms.runtime);
  return {
    openLinked: (through, target): LinkedThread => {
      const { environmentId, threadId } = target;
      const viewAtom = peers.threadView({
        environmentId: through,
        input: { environmentId, threadId },
      });
      const namesAtom = peers.names({ environmentId: through, input: {} });
      const feed = createFeed();
      // oxlint-disable-next-line effecttsgo/global-date -- numbers that never repeat after the worker started again
      const entries = createEntries(environmentId, Date.now() * 1_000, () => show());

      const labelOf = () =>
        AsyncResult.getOrElse(registry.get(namesAtom), () => null)?.links.find(
          (link) => link.environmentId === environmentId,
        )?.label ?? "the linked machine";
      const said = (error: unknown) => {
        const { title, detail } = linkedThreadFailure(error, {
          via: hostLabel(through),
          label: labelOf(),
        });
        return detail === "" ? `${title}.` : `${title}. ${detail}`;
      };
      const shown = (
        projection: OrchestrationV2ThreadProjection,
        hasEarlier: boolean,
      ): Partial<OpenThread> => {
        const { tasks, changes, running, runningSince, contextUsedPercent } =
          threadControls(projection);
        const { title, modelSelection, runtimeMode, interactionMode } = projection.thread;
        return {
          title,
          loading: false,
          hasEarlier,
          running,
          runningSince,
          contextUsedPercent,
          settings: {
            model: modelSelection,
            modelLabel: modelSelection.model,
            runtimeMode,
            interactionMode,
          },
          entries: entries.build({
            rows: feed.build({ projection, hasEarlier }),
            groupTime: feed.groupTime,
            liveRuns: liveRunsOf(projection),
            setup: null,
            answers: new Map(projection.runtimeRequests.map((request) => [request.id, request])),
            tasks,
            changes,
            queued: [],
            unconfirmed: [],
          }),
        };
      };
      const read = (): OpenThread => {
        const base: OpenThread = { ...emptyThread(target, undefined), deliveries: [] };
        if (registry.get(atoms.presentations.connectionPhaseAtom(through)) !== "connected")
          return {
            ...base,
            ...view(),
            freshness: "cached",
            loading: false,
            problem: `${hostLabel(through)} is not connected.`,
          };
        return { ...base, ...view() };
      };
      const view = (): Partial<OpenThread> => {
        const result = registry.get(viewAtom);
        const current = AsyncResult.getOrElse(result, () => null);
        const error = AsyncResult.isFailure(result)
          ? Cause.squash(result.cause)
          : (current?.error ?? null);
        const problem = error === null ? null : said(error);
        const projection = current?.thread.projection ?? null;
        return projection === null || current === null
          ? { loading: problem === null, problem }
          : {
              ...shown(projection, current.thread.historyCursor !== null),
              loadingEarlier: current.history.loading,
              freshness: problem === null ? "live" : "cached",
              problem,
            };
      };
      const state = createSignal<OpenThread>(read());
      let timer: ReturnType<typeof setTimeout> | null = null;
      const show = () => {
        timer ??= setTimeout(() => {
          timer = null;
          state.set(read());
        }, FRAME_MS);
      };
      const stops = [
        registry.subscribe(viewAtom, show),
        registry.subscribe(namesAtom, show),
        registry.subscribe(atoms.presentations.connectionPhaseAtom(through), show),
      ];
      show();
      return {
        get: state.get,
        subscribe: state.subscribe,
        toggle: (key) => {
          const fold = entries.foldOf(key);
          if (fold === null) return;
          feed.toggle(fold);
          show();
        },
        loadEarlier: () => {
          const current = AsyncResult.getOrElse(registry.get(viewAtom), () => null);
          if (current === null || current.thread.historyCursor === null)
            return Promise.resolve(failure("There is nothing earlier to load."));
          const { historyCursor } = current.thread;
          current.loadEarlier();
          return new Promise((resolve) => {
            const finish = (loaded: boolean) => {
              clearTimeout(limit);
              stop();
              resolve(loaded ? done : failure("Earlier turns could not be loaded. Try again."));
            };
            const limit = setTimeout(() => finish(false), EARLIER_MS);
            const stop = registry.subscribe(viewAtom, (result) => {
              const next = AsyncResult.getOrElse(result, () => null);
              if (next === null || next.history.loading) return;
              if (next.history.failed || next.thread.historyCursor !== historyCursor)
                queueMicrotask(() => finish(!next.history.failed));
            });
          });
        },
        detail: async (key) => {
          const activity = entries.activityOf(key);
          if (activity === null) return null;
          const { item, sourceItemId } = activity.projectedItem;
          if (!activity.fetchesDetail && item.type !== "file_change")
            return detailText(activity, item) || null;
          const answer = await askQuery(
            services,
            peers.threadItem({
              environmentId: through,
              input: {
                environmentId,
                threadId: activity.projectedItem.sourceThreadId,
                itemId: sourceItemId,
                revision: turnItemDetailRevision(item),
              },
            }),
            through,
            "",
          );
          return answer.ok && answer.value.item !== null
            ? detailText(activity, answer.value.item) || null
            : null;
        },
        close: () => {
          if (timer !== null) clearTimeout(timer);
          for (const stop of stops) stop();
        },
      };
    },
  };
}
