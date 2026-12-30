/** The tabs of a thread in T3's browser, from a list and then every event, and the dev servers T3 found. */
import { createPreviewEnvironmentAtoms } from "@t3tools/client-runtime/state/preview";
import type { DiscoveredLocalServer, PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, askQuery, type Asker } from "../../ask.ts";
import { failure, notConnected } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { DevServer, PreviewArea, Previews, PreviewsState, PreviewTab } from "./types.ts";

const tabOf = ({ tabId, navStatus, automationOwner }: PreviewSessionSnapshot): PreviewTab => {
  const common = { id: tabId, agentUses: automationOwner !== undefined, problem: null };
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
        tabs: [...sessions.values()].map(tabOf),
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
        open: async (url) => {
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
            { threadId, url: wanted, runtime: "server" },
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
          for (const stop of stops) stop();
        },
      };
    },
  };
}
