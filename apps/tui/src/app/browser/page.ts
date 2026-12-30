/** The browser tabs of a thread, which its agent can use too, and the dev servers on its machine. */
import type { DevServer, Previews, PreviewTab } from "../../client/areas/previews/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { icon } from "../../ui/icons.ts";
import { browse } from "../browse.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import { profileName, usualProfile } from "./profiles.ts";
import { addressOf, NO_ADDRESS, shownAs } from "./tab.ts";
import { refused } from "../rights.ts";
import type { App, HintEntry, Page } from "../types.ts";

const NEW = "new";
const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/u;

export type Marked =
  | { readonly kind: "tab"; readonly tab: PreviewTab }
  | { readonly kind: "server"; readonly server: DevServer };
export interface BrowserPage extends Page {
  readonly thread: () => ThreadRef;
  readonly previews: Previews;
  readonly item: () => Marked | null;
  readonly create: (profile?: string) => void;
}

/** A dev server listens on its own machine only. From another one it is reached through a port here. */
export async function openHere(
  app: App,
  { environmentId }: ThreadRef,
  address: string,
): Promise<void> {
  const host = app.overview().hosts.find((each) => each.environmentId === environmentId);
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url === null || host?.local !== false || !LOCAL.test(url.hostname)) {
    browse(app, address);
    return;
  }
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  const forwards = app.client.forwards(environmentId);
  const opened = await app.busy(`Opening port ${port} of ${host.label}`, forwards.start(port));
  forwards.close();
  if (!opened.ok) {
    app.fail(opened.message);
    return;
  }
  const here = new URL(opened.localAddress);
  // Whoever answers there may still want to hear https.
  here.protocol = url.protocol;
  here.pathname = url.pathname;
  here.search = url.search;
  here.hash = url.hash;
  browse(app, here.href);
}

export function createBrowserPage(app: App, ref: ThreadRef): BrowserPage {
  const previews = app.client.previews(ref);
  const stop = previews.subscribe(() => app.redraw("data"));

  const tabRow = ({ id, title, url, state, problem, agentUses }: PreviewTab): Item => {
    const how =
      state === "failed"
        ? inked(problem === null ? "failed" : "did not load", "failed")
        : quiet(state === "loading" ? "loading" : "");
    return {
      kind: "row",
      key: `tab:${id}`,
      icon: agentUses ? icon("working") : state === "failed" ? icon("failed") : null,
      title,
      tone: "normal",
      // The last column stays when there is little room, so it never says the title again.
      columns: title === url ? [quiet(""), how] : [how, quiet(url ?? "no address yet")],
    };
  };
  const serverRow = ({ port, name, mine }: DevServer): Item => ({
    kind: "row",
    key: `server:${port}`,
    icon: null,
    title: name ?? "A program",
    tone: mine ? "normal" : "quiet",
    columns: [quiet(mine ? "" : "not of this thread"), { text: `port ${port}` }],
  });
  const list = createList(app, {
    id: `browser:${ref.environmentId}:${ref.threadId}`,
    items: () => {
      const { loading, problem, tabs, servers } = previews.get();
      const words = problem ?? (loading ? "Loading" : null);
      return [
        ...(words === null ? [] : [{ kind: "heading" as const, text: words }]),
        ...(tabs.length === 0 ? [] : [{ kind: "heading" as const, text: "Tabs" }]),
        ...tabs.map(tabRow),
        ...(servers.length === 0 ? [] : [{ kind: "heading" as const, text: "Servers" }]),
        ...servers.map(serverRow),
        ...(words === null
          ? [
              {
                kind: "row" as const,
                key: NEW,
                icon: null,
                title: "New tab",
                tone: "quiet" as const,
                columns: [],
              },
            ]
          : []),
      ];
    },
    empty: () => "Nothing here yet.",
    enter: () => enter(),
  });
  const item = (): Marked | null => {
    const mark = list.mark();
    const { tabs, servers } = previews.get();
    const tab = tabs.find(({ id }) => `tab:${id}` === mark);
    if (tab) return { kind: "tab", tab };
    const server = servers.find(({ port }) => `server:${port}` === mark);
    return server ? { kind: "server", server } : null;
  };
  const urlOf = (marked: Marked | null) =>
    marked === null ? null : marked.kind === "tab" ? marked.tab.url : marked.server.url;
  const create = (profile = usualProfile(app)) => {
    if (refused(app, ref.environmentId, "preview:operate")) return;
    app.open({
      kind: "ask",
      title:
        profile === "default" ? "New tab" : `New tab with the profile ${profileName(app, profile)}`,
      about: "It opens on the machine of the thread, where its agent can use it.",
      placeholder: "http://localhost:5173",
      enter: "open",
      run: (text) => {
        const url = addressOf(text);
        if (url === null) return NO_ADDRESS;
        void app.act(() => previews.open(url, profile), { say: "The tab is open there." });
        return null;
      },
    });
  };
  const enter = () => {
    const url = urlOf(item());
    if (url !== null) void openHere(app, ref, url);
    else if (list.mark() === NEW) create();
    else if (item()) app.fail("This tab has no address yet.");
  };

  return {
    key: `browser:${ref.environmentId}:${ref.threadId}`,
    previews,
    item,
    create,
    thread: () => ref,
    title: () => ({ text: "Browser", where: app.rowOf(ref)?.title ?? "" }),
    places: () => ["browser", "read"],
    marked: () => [...(item() ? [item()!.kind] : []), "browser"],
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      ...(item()
        ? [{ id: "page.enter", label: "open" }]
        : list.mark() === NEW
          ? [{ id: "page.enter", label: "open one" }]
          : []),
      ...(item()
        ? ["browser.close", ...(item()?.kind === "tab" ? ["browser.address"] : []), "browser.copy"]
        : []),
      // Without room it says more than the letters it holds.
      { keys: "m", label: "actions", out: true, run: () => app.table.run("app.menu") },
      "page.back",
    ],
    status: () => {
      const { tabs } = previews.get();
      return { left: [], right: tabs.length > 0 ? [quiet(count(tabs.length, "tab"))] : [] };
    },
    body: list.body,
    moves: {
      ...list.moves,
      copy: () => {
        const url = urlOf(item());
        if (url !== null) app.copy(url, "Address");
      },
    },
    foot: () => {
      const now = item();
      if (now === null) return [];
      if (now.kind === "server")
        return [
          { text: now.server.url },
          quiet(now.server.mine ? "   started in this thread" : "   T3 Code did not start it here"),
        ];
      const { agentUses, held, problem, url } = now.tab;
      if (problem !== null) return [inked(problem, "failed")];
      const how = shownAs(app, now.tab);
      return [
        ...(agentUses && !held ? [{ text: "The agent uses it   " }] : []),
        ...(how === "" ? [] : [held ? inked(`${how}   `, "accent") : { text: `${how}   ` }]),
        agentUses || how !== "" ? quiet(url ?? "") : { text: url ?? "" },
      ];
    },
    close: () => {
      stop();
      previews.close();
    },
  };
}
