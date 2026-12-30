import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { PreviewArea, PreviewsState } from "./types.ts";

const ok = { ok: true } as const;

/** The agent looks at the dev server, one page did not load, and another server belongs to somebody else. */
export function fakePreviews(simulation: Simulation): PreviewArea {
  const threads = new Map<string, Source<PreviewsState>>();
  let opened = 0;
  return {
    previews: ({ environmentId, threadId }) => {
      const key = `${environmentId}:${threadId}`;
      const state =
        threads.get(key) ??
        createSignal<PreviewsState>({
          loading: false,
          problem: null,
          tabs: [
            {
              id: "tab-1",
              title: "Scoreboard",
              url: "http://localhost:5173/",
              state: "open",
              problem: null,
              agentUses: true,
            },
            {
              id: "tab-2",
              title: "http://localhost:4000/",
              url: "http://localhost:4000/",
              state: "failed",
              problem: "Nothing answers there.",
              agentUses: false,
            },
          ],
          servers: [
            {
              port: 5173,
              name: "vite",
              url: "http://localhost:5173/",
              mine: true,
              canStop: true,
            },
            {
              port: 8080,
              name: null,
              url: "http://localhost:8080/",
              mine: false,
              canStop: false,
            },
          ],
        });
      threads.set(key, state);
      const patch = (change: Partial<PreviewsState>) => state.set({ ...state.get(), ...change });
      return {
        get: state.get,
        subscribe: state.subscribe,
        open: (url) =>
          simulation.act("previews.open", environmentId, () => {
            if (!URL.canParse(url)) return fail("This is not an address.");
            patch({
              tabs: [
                ...state.get().tabs,
                {
                  id: `tab-new-${(opened += 1)}`,
                  title: url,
                  url,
                  state: "loading",
                  problem: null,
                  agentUses: false,
                },
              ],
            });
            return ok;
          }),
        closeTab: (id) =>
          simulation.act("previews.closeTab", environmentId, () => {
            patch({ tabs: state.get().tabs.filter((tab) => tab.id !== id) });
            return ok;
          }),
        stopServer: (port) =>
          simulation.act("previews.stopServer", environmentId, () => {
            const server = state.get().servers.find((one) => one.port === port);
            if (server === undefined) return fail("This server is no longer running.");
            if (!server.canStop) return fail("T3 does not know which program this is.");
            patch({ servers: state.get().servers.filter((one) => one !== server) });
            return ok;
          }),
        close: () => {},
      };
    },
  };
}
