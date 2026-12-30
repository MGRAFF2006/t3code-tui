/** What can be done with a tab that runs on the machine, without seeing it. */
import {
  type Appearance,
  type PageSizeChoice,
  type Previews,
  type PreviewTab,
  type Where,
  ZOOMS,
} from "../../client/areas/previews/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { toBoxIfHere } from "../to-box.ts";
import type { App } from "../types.ts";
import { profileName } from "./profiles.ts";

const LEAST = 240;
const MOST = 3_840;
export const percent = (zoom: number) => `${Math.round(zoom * 100)} %`;

/** `http://localhost:3000` for what somebody typed: an address, a port, a name. null when it is none. */
export function addressOf(typed: string): string | null {
  const text = typed.trim();
  const url = /^[a-z][a-z0-9+.-]*:\/\//iu.test(text)
    ? text
    : /^\d+$/u.test(text)
      ? `http://localhost:${text}`
      : `${/^(?:localhost|127\.)/u.test(text) ? "http" : "https"}://${text}`;
  return text === "" || /\s/u.test(text) || !URL.canParse(url) ? null : url;
}
export const NO_ADDRESS = "Write an address, or the number of a port.";

/** How it is shown, for the line under the page. What is as usual is left out. */
export const shownAs = (app: App, { zoom, appearance, size, profile, held }: PreviewTab): string =>
  [
    ...(held ? ["you have control"] : []),
    ...(size === null ? [] : [size]),
    ...(zoom === 1 ? [] : [percent(zoom)]),
    ...(appearance === "system" ? [] : [appearance]),
    ...(profile === "default" ? [] : [`profile ${profileName(app, profile)}`]),
  ].join(", ");

/** An agent that works in the tab is interrupted, so that needs a yes. */
function interrupting(app: App, tab: PreviewTab, what: string, run: () => void): void {
  if (!tab.agentUses || tab.held) {
    run();
    return;
  }
  app.open({
    kind: "choose",
    title: `${what} while the agent uses this tab?`,
    text: "It loses the tab for a moment and can be confused by another page.",
    answers: [
      { key: "y", label: "Do it", run },
      { key: "n", label: "Leave it to the agent", run: () => {} },
    ],
  });
}

export function go(app: App, previews: Previews, tab: PreviewTab, where: Where): void {
  const words =
    typeof where === "object"
      ? `Go to ${where.url}`
      : where === "back"
        ? "Go back"
        : where === "forward"
          ? "Go forward"
          : "Reload";
  interrupting(
    app,
    tab,
    words,
    () => void app.act(() => previews.go(tab.id, where), { busy: words }),
  );
}

export const askAddress = (app: App, previews: Previews, tab: PreviewTab): void =>
  app.open({
    kind: "ask",
    title: "Another address in this tab",
    text: tab.url ?? "",
    placeholder: "http://localhost:5173",
    enter: "go there",
    run: (typed) => {
      const url = addressOf(typed);
      if (url === null) return NO_ADDRESS;
      // An agent in the tab has to be asked about first, so the line cannot wait.
      if (!tab.agentUses || tab.held)
        return app.enter(() => previews.go(tab.id, { url }), { busy: `Go to ${url}` });
      go(app, previews, tab, { url });
      return null;
    },
  });

export const pickZoom = (app: App, previews: Previews, tab: PreviewTab): void =>
  app.open({
    kind: "pick",
    title: "Zoom of the page",
    placeholder: "Type a number",
    enter: "take it",
    rows: (query) =>
      ZOOMS.filter((zoom) => percent(zoom).startsWith(query.trim())).map((zoom) => ({
        key: String(zoom),
        title: percent(zoom),
        bold: zoom === tab.zoom,
        run: () =>
          void app.act(() => previews.zoom(tab.id, zoom), {
            say: `Zoom ${percent(zoom)}. ^Z undoes`,
            undo: () => previews.zoom(tab.id, tab.zoom),
          }),
      })),
  });

export function pickAppearance(app: App, previews: Previews, tab: PreviewTab): void {
  const values: ReadonlyArray<readonly [Appearance, string]> = [
    ["system", "As the machine has it"],
    ["light", "Light"],
    ["dark", "Dark"],
  ];
  app.open({
    kind: "choose",
    title: "Light or dark",
    text: "What the page is told that its reader wants.",
    answers: values.map(([value, label], index) => ({
      key: String(index + 1),
      label: `${label}${value === tab.appearance ? `  ${SYMBOLS.done}` : ""}`,
      run: () =>
        void app.act(() => previews.appearance(tab.id, value), {
          say: `${label}. ^Z undoes`,
          undo: () => previews.appearance(tab.id, tab.appearance),
        }),
    })),
  });
}

/** `1280x800`, or null. */
export function readSize(text: string): { readonly width: number; readonly height: number } | null {
  const [, across, down] = /^(\d+)\s*[x×*]\s*(\d+)$/iu.exec(text.trim()) ?? [];
  const [width, height] = [Number(across), Number(down)];
  const fits = (side: number) => side >= LEAST && side <= MOST;
  return fits(width) && fits(height) && width * height <= 3_840 * 2_160 ? { width, height } : null;
}

export function pickSize(app: App, previews: Previews, tab: PreviewTab): void {
  const { sizes } = previews.get();
  const take = (size: PageSizeChoice, words: string) =>
    void app.act(() => previews.resize(tab.id, size), { say: `The page is ${words}.` });
  app.open({
    kind: "pick",
    title: "Size of the page",
    placeholder: "A device, or a size such as 1280x800",
    enter: "take it",
    emptyFor: () => `Write it like 1280x800, each side from ${LEAST} to ${MOST}.`,
    rows: (query) => {
      const wanted = query.trim().toLowerCase().split(/\s+/u);
      const own = readSize(query);
      if (own)
        return [
          {
            key: "own",
            title: `${own.width} × ${own.height}`,
            run: () => take(own, `${own.width} × ${own.height} now`),
          },
        ];
      return [
        {
          key: "fill",
          title: "As large as the window",
          note: "of whoever watches it",
          run: () => take("fill", "as large as the window now"),
        },
        ...sizes.flatMap(({ id, name, kind, width, height }) =>
          [false, true].map((turned) => {
            const pixels = turned ? `${height} × ${width}` : `${width} × ${height}`;
            return {
              key: `${id}:${turned}`,
              title: name,
              note: `${kind.toLowerCase()}, ${pixels}${turned ? ", turned" : ""}`,
              run: () =>
                take(
                  { device: id, turned },
                  `an ${name} now, ${pixels}`.replace(/^an (?![AEIOaeio])/u, "a "),
                ),
            };
          }),
        ),
      ].filter(({ title, note }) =>
        wanted.every((word) => `${title} ${note}`.toLowerCase().includes(word)),
      );
    },
  });
}

export function clear(
  app: App,
  previews: Previews,
  tab: PreviewTab,
  what: "cookies" | "cache",
): void {
  const run = () =>
    void app.act(() => previews.clear(tab.id, what), {
      say: what === "cookies" ? "The cookies are deleted." : "The cache is empty.",
    });
  if (what === "cache") run();
  else
    app.open({
      kind: "choose",
      title: `Delete the cookies of “${profileName(app, tab.profile)}”?`,
      text: "Every tab of this profile on the machine is signed out, those of other threads too.",
      answers: [
        { key: "y", label: "Delete them", run },
        { key: "n", label: "Keep them", run: () => {} },
      ],
    });
}

/** Into the message of the thread, where one more thing can be written before it is sent. */
export async function picture(
  app: App,
  previews: Previews,
  ref: ThreadRef,
  tab: PreviewTab,
): Promise<void> {
  const isHere = app.here();
  const taken = await app.busy("Taking a picture of the page", previews.picture(tab.id));
  if (!taken.ok) {
    app.fail(taken.message);
    return;
  }
  const name = `${(tab.url === null ? "page" : new URL(tab.url).host).replace(/[^\w.-]+/gu, "-")}.jpg`;
  const handle = app.client.open(ref);
  const added = await handle.draft.attach({ name, bytes: taken.bytes });
  handle.close();
  if (added.ok) toBoxIfHere(app, ref, "The picture is in your next message.", isHere);
  else app.fail(added.message);
}

export function hold(app: App, previews: Previews, tab: PreviewTab): void {
  if (tab.held) {
    void app.act(() => previews.hold(tab.id, false), { say: "The agent can use the tab again." });
    return;
  }
  const run = () =>
    void app.act(() => previews.hold(tab.id, true), {
      busy: "Taking control",
      say: "You have control. The agent waits until you give it back.",
    });
  if (!tab.agentUses) {
    run();
    return;
  }
  app.open({
    kind: "choose",
    title: "Take this tab from the agent?",
    text: "It waits until you give it back or leave this page.",
    answers: [
      { key: "y", label: "Take control", run },
      { key: "n", label: "Leave it to the agent", run: () => {} },
    ],
  });
}
