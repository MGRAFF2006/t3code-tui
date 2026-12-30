import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { PreviewArea, PreviewsState, PreviewTab } from "./types.ts";

const ok = { ok: true } as const;
const PLAIN = {
  held: false,
  canGoBack: false,
  canGoForward: false,
  zoom: 1,
  appearance: "system",
  size: null,
  profile: "default",
} as const;
const SIZES = [
  { id: "iphone-se", name: "iPhone SE", kind: "Phone", width: 375, height: 667 },
  { id: "ipad-air", name: "iPad Air", kind: "Tablet", width: 820, height: 1180 },
] as const;
/** The smallest JPEG there is: one grey point. */
const PICTURE = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  ),
  (char) => char.charCodeAt(0),
);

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
              ...PLAIN,
              agentUses: true,
              canGoBack: true,
            },
            {
              id: "tab-2",
              title: "http://localhost:4000/",
              url: "http://localhost:4000/",
              state: "failed",
              problem: "Nothing answers there.",
              ...PLAIN,
              agentUses: false,
            },
          ],
          sizes: SIZES,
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
      const change = (action: string, id: string, make: (tab: PreviewTab) => Partial<PreviewTab>) =>
        simulation.act(`previews.${action}`, environmentId, () => {
          if (!state.get().tabs.some((tab) => tab.id === id))
            return fail("This tab is not there any more.");
          patch({
            tabs: state.get().tabs.map((tab) => (tab.id === id ? { ...tab, ...make(tab) } : tab)),
          });
          return ok;
        });
      const patch = (change: Partial<PreviewsState>) => state.set({ ...state.get(), ...change });
      return {
        get: state.get,
        subscribe: state.subscribe,
        open: (url, profile = "default") =>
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
                  ...PLAIN,
                  agentUses: false,
                  profile,
                },
              ],
            });
            return ok;
          }),
        go: (id, where) =>
          change("go", id, () =>
            typeof where === "object"
              ? { url: where.url, title: where.url, canGoBack: true, state: "open", problem: null }
              : where === "back"
                ? { canGoBack: false, canGoForward: true }
                : where === "forward"
                  ? { canGoBack: true, canGoForward: false }
                  : { state: "open", problem: null },
          ),
        zoom: (id, zoom) => change("zoom", id, () => ({ zoom })),
        appearance: (id, appearance) => change("appearance", id, () => ({ appearance })),
        resize: (id, size) =>
          change("resize", id, () => {
            if (size === "fill") return { size: null };
            if ("width" in size) return { size: `${size.width} × ${size.height}` };
            const { name, width, height } = SIZES.find((each) => each.id === size.device)!;
            const [across, down] = size.turned ? [height, width] : [width, height];
            return { size: `${name}, ${across} × ${down}` };
          }),
        clear: (id) => change("clear", id, () => ({})),
        clearProfile: (profile) =>
          simulation.act("previews.clearProfile", environmentId, () => {
            patch({ tabs: state.get().tabs.filter((tab) => tab.profile !== profile) });
            return ok;
          }),
        picture: (id) =>
          simulation.act("previews.picture", environmentId, () =>
            state.get().tabs.some((tab) => tab.id === id)
              ? { ok: true as const, bytes: PICTURE }
              : fail("This tab is not there any more."),
          ),
        hold: (id, held) => change("hold", id, () => ({ held })),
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
