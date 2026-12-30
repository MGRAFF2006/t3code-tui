import type { DevicesPage } from "../devices/page.ts";
import type { Previews, PreviewTab } from "../../client/areas/previews/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { mayNot, needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { type BrowserPage, createBrowserPage } from "./page.ts";
import { openProfiles, pickProfile } from "./profiles.ts";
import {
  askAddress,
  clear,
  go,
  hold,
  percent,
  pickAppearance,
  pickSize,
  pickZoom,
  picture,
} from "./tab.ts";
import { openView } from "./view.ts";

const pageOf = (app: App): BrowserPage | null => {
  const page = app.page();
  return page.places().includes("browser") ? (page as BrowserPage) : null;
};
/** The thread of the page, that of the marked device, the one that is open or marked, or that was open last. */
const threadOf = (app: App): ThreadRef | null => {
  const page = app.page();
  if (page.places().includes("devices"))
    return (page as DevicesPage).device()?.device.openIn ?? null;
  const last = app.history.keys()[0];
  const visited = app.overview().threads.find(({ key }) => key === last)?.ref;
  return page.thread?.() ?? app.target()?.ref ?? visited ?? null;
};
const NONE = "Open a thread first.";

function close(app: App, page: BrowserPage): void {
  const now = page.item();
  if (now?.kind === "tab") {
    const { id, url } = now.tab;
    void app.act(() => page.previews.closeTab(id), {
      say: url === null ? "Closed." : "Closed. ^Z undoes",
      ...(url !== null && { undo: () => page.previews.open(url) }),
    });
  } else if (now) {
    const { port, name } = now.server;
    app.open({
      kind: "choose",
      title: `Stop ${name ?? "the program"} on port ${port}?`,
      text: "The program ends. Who uses it gets no answer any more.",
      answers: [
        {
          key: "y",
          label: "Stop it",
          run: () =>
            void app.act(() => page.previews.stopServer(port), { say: `Port ${port} is free.` }),
        },
        { key: "n", label: "Let it run", run: () => {} },
      ],
    });
  }
}

const tabOf = (app: App): PreviewTab | null => {
  const now = pageOf(app)?.item();
  return now?.kind === "tab" ? now.tab : null;
};
/** Something for the marked tab. */
const forTab = (
  id: string,
  name: string | ((tab: PreviewTab) => string),
  run: (app: App, previews: Previews, tab: PreviewTab) => void,
  more: Partial<Omit<Action, "when">> & { readonly when?: (tab: PreviewTab) => boolean } = {},
): Action => ({
  id: `browser.${id}`,
  on: "tab",
  where: ["browser"],
  ...more,
  name: (app) => {
    const tab = tabOf(app);
    return typeof name === "string" ? name : tab ? name(tab) : "";
  },
  when: (app) => {
    const tab = tabOf(app);
    return tab !== null && (more.when?.(tab) ?? true);
  },
  run: (app) => {
    const [page, tab] = [pageOf(app), tabOf(app)];
    if (page && tab) run(app, page.previews, tab);
  },
});
const machineOf = (app: App) => {
  const id = pageOf(app)?.thread().environmentId;
  return app.overview().hosts.find((host) => host.environmentId === id)?.label ?? "this machine";
};

const tabActions: ReadonlyArray<Action> = [
  forTab("address", "Go to another address", askAddress, {
    terms: ["navigate", "url", "page"],
    keys: ["e"],
    hint: "address",
    help: "another address in this tab",
  }),
  forTab("back", "Back", (app, previews, tab) => go(app, previews, tab, "back"), {
    terms: ["history"],
    when: ({ canGoBack }) => canGoBack,
  }),
  forTab("forward", "Forward", (app, previews, tab) => go(app, previews, tab, "forward"), {
    terms: ["history"],
    when: ({ canGoForward }) => canGoForward,
  }),
  forTab("reload", "Reload", (app, previews, tab) => go(app, previews, tab, "reload"), {
    terms: ["refresh"],
  }),
  forTab(
    "reload-all",
    "Reload without the cache",
    (app, previews, tab) => go(app, previews, tab, "reload without cache"),
    { terms: ["refresh", "hard"] },
  ),
  {
    ...forTab("picture", "Picture of the page into the message", () => {}),
    terms: ["screenshot", "capture", "image", "attach"],
    keys: ["i"],
    help: "a picture of the page into the message",
    run: (app) => {
      const [page, tab] = [pageOf(app), tabOf(app)];
      if (page && tab) void picture(app, page.previews, page.thread(), tab);
    },
  },
  forTab("size", ({ size }) => `Size of the page: ${size ?? "as the window"}`, pickSize, {
    terms: ["viewport", "device", "phone", "iphone", "ipad", "responsive", "emulate"],
  }),
  forTab("zoom", ({ zoom }) => `Zoom: ${percent(zoom)}`, pickZoom, { terms: ["scale"] }),
  forTab(
    "appearance",
    ({ appearance }) => `Light or dark: ${appearance === "system" ? "as the machine" : appearance}`,
    pickAppearance,
    { terms: ["theme", "color scheme"] },
  ),
  forTab("hold", ({ held }) => (held ? "Give control back" : "Take control"), hold, {
    terms: ["agent", "release", "interrupt"],
  }),
  forTab("cache", "Empty the cache", (app, previews, tab) => clear(app, previews, tab, "cache"), {
    terms: ["clear"],
  }),
  forTab(
    "cookies",
    "Delete the cookies of its profile",
    (app, previews, tab) => clear(app, previews, tab, "cookies"),
    { terms: ["clear", "sign out"], danger: true },
  ),
];

/** A picture is only looking. */
const STEERS = [
  "new",
  "new-profile",
  "address",
  "back",
  "forward",
  "reload",
  "reload-all",
  "size",
  "zoom",
  "appearance",
  "hold",
  "cache",
  "cookies",
];

export const browserActions: ReadonlyArray<Action> = needing(
  Object.fromEntries(STEERS.map((id) => [`browser.${id}`, "preview:operate" as const])),
  [
    {
      id: "browser.open",
      name: "Browser",
      terms: ["preview", "tabs", "dev server", "localhost", "page"],
      when: (app) => pageOf(app) === null && (threadOf(app) !== null || NONE),
      run: (app) => {
        const ref = threadOf(app);
        if (ref) app.push(createBrowserPage(app, ref));
      },
    },
    {
      id: "browser.new",
      name: "New browser tab",
      terms: ["preview", "address"],
      on: "browser",
      where: ["browser"],
      when: (app) => {
        const page = pageOf(app);
        return page !== null && (page.previews.get().problem ?? true);
      },
      run: (app) => pageOf(app)?.create(),
    },
    {
      id: "browser.new-profile",
      name: "New tab with another profile",
      terms: ["incognito", "private", "cookies"],
      on: "browser",
      where: ["browser"],
      when: (app) => pageOf(app) !== null,
      run: (app) => pickProfile(app, ({ id }) => pageOf(app)?.create(id)),
    },
    {
      id: "browser.profiles",
      name: "Browser profiles",
      terms: ["cookies", "default", "sign-in", "clear", "import"],
      on: "browser",
      where: ["browser"],
      when: (app) => pageOf(app) !== null,
      run: (app) => {
        const page = pageOf(app);
        if (page) openProfiles(app, page.previews, machineOf(app));
      },
    },
    ...tabActions,
    {
      id: "browser.close",
      name: (app) =>
        pageOf(app)?.item()?.kind === "server" ? "Stop this server" : "Close this tab",
      keys: ["x"],
      where: ["browser"],
      on: "browser",
      hint: (app) => (pageOf(app)?.item()?.kind === "server" ? "stop" : "close"),
      help: "close the tab, stop the server",
      when: (app) => {
        const page = pageOf(app);
        const now = page?.item();
        if (!page || !now) return false;
        const { environmentId } = page.thread();
        if (now.kind === "tab") return mayNot(app, environmentId, "preview:operate") ?? true;
        return (
          mayNot(app, environmentId, "terminal:operate") ??
          (now.server.canStop || "T3 Code may not stop this one.")
        );
      },
      run: (app) => {
        const page = pageOf(app);
        if (page) close(app, page);
      },
    },
    {
      id: "browser.copy",
      name: "Copy its address",
      keys: ["c"],
      where: ["browser"],
      on: "browser",
      hint: "copy",
      help: "copy the address",
      when: (app) => {
        const now = pageOf(app)?.item();
        if (!now) return false;
        return now.kind === "server" || now.tab.url !== null || "This tab has no address yet.";
      },
      run: (app) => pageOf(app)?.moves?.copy?.(),
    },
    {
      id: "browser.view",
      name: "Open this in T3 Code's browser view",
      terms: ["record", "video", "annotate", "element", "take control", "device"],
      on: "browser",
      when: (app) => {
        const ref = threadOf(app);
        if (ref === null)
          return app.page().places().includes("devices")
            ? "No thread has this device open. Enter gives it to one."
            : NONE;
        return (
          app.client.webPage(ref.environmentId, "/") !== null ||
          "The address of this machine is not known yet."
        );
      },
      run: (app) => {
        const ref = threadOf(app);
        if (ref) openView(app, ref);
      },
    },
  ],
  (app) => pageOf(app)?.thread().environmentId,
);
