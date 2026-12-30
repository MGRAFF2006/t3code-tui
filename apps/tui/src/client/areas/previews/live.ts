/** The tabs of a thread in T3's browser, from a list and then every event, and the dev servers T3 found. */
// oxlint-disable effecttsgo/global-timers -- the edge between a socket and the interface
import { createPreviewEnvironmentAtoms } from "@t3tools/client-runtime/state/preview";
import type {
  DiscoveredLocalServer,
  PreviewSessionSnapshot,
  PreviewViewportSetting,
  PreviewZoomFactor,
} from "@t3tools/contracts/preview";
import { PREVIEW_VIEWPORT_PRESETS, resolvePreviewViewport } from "@t3tools/shared/previewViewport";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, askQuery, type Asker } from "../../ask.ts";
import type { Result } from "../../types.ts";
import { done, failure, notConnected } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import { type Driver, pictureOf, takeTab } from "./drive.ts";
import {
  type DevServer,
  type PageSize,
  type PageSizeChoice,
  type PreviewArea,
  type Previews,
  type PreviewsState,
  type PreviewTab,
  USUAL_PROFILE,
} from "./types.ts";

/** How long a page may take to begin, before control is given back. It loads on by itself. */
const BEGIN_MS = 3_000;
const STEP_MS = 100;
const SIZES: ReadonlyArray<PageSize> = PREVIEW_VIEWPORT_PRESETS.map(
  ({ id, label, category, width, height }) => ({ id, name: label, kind: category, width, height }),
);
const sizeWords = (viewport: PreviewViewportSetting | undefined): string | null => {
  if (viewport === undefined || viewport._tag === "fill") return null;
  const pixels = `${viewport.width} × ${viewport.height}`;
  const device =
    viewport._tag === "preset" ? SIZES.find(({ id }) => id === viewport.presetId) : undefined;
  return device ? `${device.name}, ${pixels}` : pixels;
};
const settingOf = (size: PageSizeChoice): PreviewViewportSetting => {
  if (size === "fill") return { _tag: "fill" };
  if ("width" in size) return { _tag: "freeform", width: size.width, height: size.height };
  const device = PREVIEW_VIEWPORT_PRESETS.find(({ id }) => id === size.device);
  if (!device) throw new Error(`T3 knows no device ${size.device}.`);
  return resolvePreviewViewport({
    mode: "preset",
    preset: device.id,
    orientation: device.width > device.height !== size.turned ? "landscape" : "portrait",
  });
};

const tabOf = (snapshot: PreviewSessionSnapshot, held: boolean): PreviewTab => {
  const { tabId, navStatus, automationOwner, canGoBack, canGoForward } = snapshot;
  const common = {
    id: tabId,
    agentUses: automationOwner !== undefined,
    problem: null,
    held,
    canGoBack,
    canGoForward,
    zoom: snapshot.zoomFactor ?? 1,
    appearance: snapshot.colorScheme ?? ("system" as const),
    size: sizeWords(snapshot.viewport),
    profile: snapshot.profileId ?? USUAL_PROFILE,
  };
  if (navStatus._tag === "Idle")
    return { ...common, title: "New tab", url: null, state: "open" as const };
  const { url, title } = navStatus;
  const page = { ...common, title: title.trim() === "" ? url : title, url };
  switch (navStatus._tag) {
    case "Loading":
      return { ...page, state: "loading" };
    case "Success":
      return { ...page, state: "open" };
    case "LoadFailed":
      return {
        ...page,
        state: "failed",
        problem: navStatus.description || "The page could not be loaded.",
      };
  }
};

export function createPreviews(services: Asker): PreviewArea {
  const { atoms, registry, hostLabel } = services;
  const preview = createPreviewEnvironmentAtoms(atoms.runtime);
  return {
    previews: ({ environmentId, threadId }): Previews => {
      const at = { environmentId, input: { threadId } };
      const listAtom = preview.list(at);
      const eventsAtom = preview.events({ environmentId, input: {} });
      const serversAtom = preview.discoveredServers({ environmentId, input: {} });
      const phaseAtom = atoms.presentations.connectionPhaseAtom(environmentId);
      const connected = () => registry.get(phaseAtom) === "connected";
      let sessions = new Map<string, PreviewSessionSnapshot>();
      /** A list that was asked for before an event may not undo it. */
      let newest: { readonly epoch: string; readonly revision: number } | null = null;
      let loading = true;
      let problem: string | null = null;
      let closed = false;

      const held = new Map<string, Driver>();
      const taking = new Map<string, Promise<Result>>();
      const adjust = (
        tabId: string,
        change: {
          readonly zoomFactor?: PreviewZoomFactor;
          readonly colorScheme?: PreviewTab["appearance"];
          readonly clear?: "cookies" | "cache";
        },
      ) =>
        act(
          services,
          preview.adjust,
          environmentId,
          { threadId, tabId, ...change },
          "The tab could not be changed.",
        );
      const target = (tabId: string) => ({ environmentId, threadId, tabId });

      const discovered = (): ReadonlyArray<DiscoveredLocalServer> =>
        AsyncResult.getOrElse(registry.get(serversAtom), () => null)?.servers ?? [];
      const serverOf = (server: DiscoveredLocalServer): DevServer => ({
        port: server.port,
        name: server.processName,
        url: server.url,
        mine: server.terminal?.threadId === threadId || server.agent?.threadId === threadId,
        canStop:
          server.pid !== null &&
          registry.get(atoms.server.configValueAtom(environmentId))?.environment.capabilities
            .localServerStop === true &&
          registry.get(preview.stopLocalServer.permissionAtom(environmentId)),
      });
      const read = (): PreviewsState => ({
        loading: loading && connected(),
        problem: connected() ? problem : `${hostLabel(environmentId)} is not connected.`,
        tabs: [...sessions.values()].map((session) => tabOf(session, held.has(session.tabId))),
        sizes: SIZES,
        servers: discovered()
          .map(serverOf)
          .toSorted(
            (left, right) => Number(right.mine) - Number(left.mine) || left.port - right.port,
          ),
      });
      const state = createSignal(read());
      const show = () => {
        if (!closed) state.set(keep(state.get(), read()));
      };
      const load = async () => {
        registry.refresh(listAtom);
        const answer = await askQuery(
          services,
          listAtom,
          environmentId,
          "The tabs of this thread could not be read.",
        );
        loading = false;
        problem = answer.ok ? null : answer.message;
        if (answer.ok) {
          const { serverEpoch: epoch, revision } = answer.value;
          if (newest === null || newest.epoch !== epoch || revision >= newest.revision) {
            newest = { epoch, revision };
            sessions = new Map(answer.value.sessions.map((session) => [session.tabId, session]));
          }
        }
        show();
      };
      const stops = [
        registry.mount(listAtom),
        registry.subscribe(eventsAtom, (result) => {
          const event = AsyncResult.getOrElse(result, () => null);
          if (event === null || event.threadId !== threadId) return;
          const { serverEpoch: epoch, revision } = event;
          if (newest?.epoch === epoch && revision < newest.revision) return;
          newest = { epoch, revision };
          const before = sessions.get(event.tabId);
          if (event.type === "closed") sessions.delete(event.tabId);
          else if (event.type !== "failed") sessions.set(event.tabId, event.snapshot);
          else if (before) {
            const { url, title, code, description } = event;
            sessions.set(event.tabId, {
              ...before,
              navStatus: { _tag: "LoadFailed", url, title, code, description },
            });
          }
          show();
        }),
        registry.subscribe(serversAtom, () => queueMicrotask(show)),
        registry.subscribe(phaseAtom, (phase) => {
          queueMicrotask(phase === "connected" ? () => void load() : show);
        }),
      ];
      void load();
      return {
        get: state.get,
        subscribe: state.subscribe,
        go: async (tabId, where) => {
          const mine = held.get(tabId);
          const taken = mine
            ? { ok: true as const, driver: mine }
            : await takeTab(services, target(tabId), () => {});
          if (!taken.ok) return taken;
          const before = sessions.get(tabId);
          const sent = taken.driver.send(
            typeof where === "object"
              ? { type: "navigate", url: where.url }
              : where === "back" || where === "forward"
                ? { type: "history", delta: where === "back" ? -1 : 1 }
                : { type: "reload", ignoreCache: where === "reload without cache" },
          );
          // Control is only given back once the page moves, or the step would be dropped with it.
          for (let waited = 0; sent && waited < BEGIN_MS; waited += STEP_MS) {
            if (sessions.get(tabId) !== before) break;
            await new Promise((resolve) => setTimeout(resolve, STEP_MS));
          }
          if (!mine) taken.driver.stop();
          return sent ? done : failure("The tab did not take it.");
        },
        zoom: (tabId, factor) => adjust(tabId, { zoomFactor: factor as PreviewZoomFactor }),
        appearance: (tabId, colorScheme) => adjust(tabId, { colorScheme }),
        clear: (tabId, clear) => adjust(tabId, { clear }),
        resize: (tabId, size) =>
          act(
            services,
            preview.resize,
            environmentId,
            { threadId, tabId, viewport: settingOf(size) },
            "The size could not be changed.",
          ),
        clearProfile: (profileId) =>
          act(
            services,
            preview.clearProfile,
            environmentId,
            { profileId },
            "The profile could not be emptied.",
          ),
        picture: (tabId) => pictureOf(services, target(tabId)),
        hold: async (tabId, wanted) => {
          if (!wanted) await taking.get(tabId);
          const mine = held.get(tabId);
          if (!wanted) {
            mine?.stop();
            held.delete(tabId);
            show();
            return done;
          }
          if (mine) return done;
          const take = async (): Promise<Result> => {
            const taken = await takeTab(services, target(tabId), () => {
              held.delete(tabId);
              show();
            });
            if (!taken.ok) return taken;
            if (closed) taken.driver.stop();
            else held.set(tabId, taken.driver);
            show();
            return done;
          };
          // A second press while it is on its way is the same wish.
          const now = taking.get(tabId) ?? take().finally(() => taking.delete(tabId));
          taking.set(tabId, now);
          return now;
        },
        open: async (url, profileId) => {
          const wanted =
            /^[a-z][\w+.-]*:/iu.test(url.trim()) && !/^[\w.-]+:\d/u.test(url.trim())
              ? url.trim()
              : `http://${url.trim()}`;
          if (!URL.canParse(wanted) || !/^https?:$/u.test(new URL(wanted).protocol))
            return failure("This is not the address of a page.");
          return act(
            services,
            preview.open,
            environmentId,
            { threadId, url: wanted, runtime: "server", ...(profileId && { profileId }) },
            "The page could not be opened.",
          );
        },
        closeTab: (tabId) =>
          act(
            services,
            preview.close,
            environmentId,
            { threadId, tabId },
            "The tab could not be closed.",
          ),
        stopServer: async (port) => {
          if (!connected()) return failure(notConnected(hostLabel(environmentId)));
          const server = discovered().find((one) => one.port === port);
          if (server === undefined) return failure("This server is no longer running.");
          if (server.pid === null) return failure("T3 does not know which program this is.");
          return act(
            services,
            preview.stopLocalServer,
            environmentId,
            { pid: server.pid, port },
            "The server could not be stopped.",
          );
        },
        close: () => {
          closed = true;
          for (const driver of held.values()) driver.stop();
          for (const stop of stops) stop();
        },
      };
    },
  };
}
