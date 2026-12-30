import type { DevicesPage } from "../devices/page.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { Action, App } from "../types.ts";
import { type BrowserPage, createBrowserPage } from "./page.ts";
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

export const browserActions: ReadonlyArray<Action> = [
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
    id: "browser.close",
    name: (app) => (pageOf(app)?.item()?.kind === "server" ? "Stop this server" : "Close this tab"),
    keys: ["x"],
    where: ["browser"],
    on: "browser",
    hint: (app) => (pageOf(app)?.item()?.kind === "server" ? "stop" : "close"),
    help: "close the tab, stop the server",
    when: (app) => {
      const now = pageOf(app)?.item();
      if (!now) return false;
      return now.kind === "tab" || now.server.canStop || "T3 Code may not stop this one.";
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
    terms: [
      "screenshot",
      "capture",
      "record",
      "video",
      "viewport",
      "annotate",
      "element",
      "take control",
      "device",
    ],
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
];
