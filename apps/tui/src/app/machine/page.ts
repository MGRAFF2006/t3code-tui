/** A reading page about one machine. `o` shows the same about another one. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Host } from "../../client/types.ts";
import type { Span } from "../../ui/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { connectedHosts } from "../machine-list.ts";
import { createReader, type Piece } from "../reader.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { hostPlace } from "../place-name.ts";

interface Live<State> {
  readonly get: () => State;
  readonly subscribe: (listener: () => void) => () => void;
  readonly close: () => void;
}
/** What is open of the parts that are one line otherwise. */
export interface Folds {
  readonly isOpen: (id: string) => boolean;
  readonly toggle: (id: string) => void;
}

export interface MachinePage<Handle, About> extends Page {
  readonly host: () => Host | null;
  readonly live: () => Handle;
  readonly about: () => About | null;
  readonly canSwitch: () => boolean;
  readonly switchMachine: () => void;
}

const MINUTE = 60_000;

export function createMachinePage<State, Handle extends Live<State>, About>(
  app: App,
  first: EnvironmentId,
  options: {
    readonly place: string;
    readonly title: string;
    readonly open: (environmentId: EnvironmentId) => Handle;
    readonly pieces: (
      state: State,
      about: { readonly host: Host | null; readonly now: number; readonly folds: Folds },
    ) => ReadonlyArray<Piece<About>>;
    readonly enter: (about: About, folds: Folds) => void;
    /** What Enter does there, or null. */
    readonly enterWords: (about: About) => string | null;
    readonly kinds: (about: About | null) => ReadonlyArray<string>;
    readonly hints: ReadonlyArray<HintEntry>;
    readonly foot?: (about: About | null) => ReadonlyArray<Span>;
    readonly right: (state: State, now: number) => ReadonlyArray<Span>;
    /** In place of the marked part. */
    readonly copy?: (state: State) => void;
  },
): MachinePage<Handle, About> {
  let environmentId = first;
  const opened = new Set<string>();
  let folded = 0;
  const folds: Folds = {
    isOpen: (id) => opened.has(id),
    toggle: (id) => {
      if (!opened.delete(id)) opened.add(id);
      folded += 1;
      app.redraw();
    },
  };
  const host = () =>
    app.overview().hosts.find((each) => each.environmentId === environmentId) ?? null;

  const show = (id: EnvironmentId) => {
    environmentId = id;
    opened.clear();
    const handle = options.open(id);
    const stop = handle.subscribe(() => app.redraw("data"));
    let drawn: {
      readonly of: State;
      readonly at: string;
      readonly pieces: ReadonlyArray<Piece<About>>;
    } | null = null;
    const pieces = () => {
      const of = handle.get();
      const now = app.clock.now();
      const at = `${Math.floor(now / MINUTE)} ${folded}`;
      if (drawn?.of !== of || drawn.at !== at)
        drawn = { of, at, pieces: options.pieces(of, { host: host(), now, folds }) };
      return drawn.pieces;
    };
    const reader = createReader<About>(app, {
      pieces,
      enter: () => {
        const about = reader.about();
        if (about !== null) options.enter(about, folds);
      },
      copied: "Text",
    });
    return {
      handle,
      reader,
      close: () => {
        stop();
        handle.close();
      },
    };
  };
  let shown = show(first);
  const others = () => connectedHosts(app).filter((each) => each.environmentId !== environmentId);

  return {
    key: `${options.place}:${first}`,
    host,
    live: () => shown.handle,
    about: () => shown.reader.about(),
    canSwitch: () => others().length > 0,
    switchMachine: () =>
      app.open({
        kind: "pick",
        title: `${options.title} of`,
        placeholder: "A machine",
        enter: "show",
        rows: (query) =>
          others()
            .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
            .map(({ environmentId: id, label }) => ({
              key: id,
              title: label,
              run: () => {
                shown.close();
                shown = show(id);
                app.redraw();
              },
            })),
      }),
    title: () => {
      const at = host();
      return {
        text: options.title,
        where: at === null ? "" : hostPlace(app, at),
        always: app.overview().hosts.length > 1,
      };
    },
    places: () => [options.place, "machine", "read"],
    marked: () => options.kinds(shown.reader.about()),
    hints: () => {
      const about = shown.reader.about();
      const words = about === null ? null : options.enterWords(about);
      return [
        "page.step",
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        ...options.hints,
        "machine.switch",
        "page.back",
      ];
    },
    status: () => ({ left: [], right: options.right(shown.handle.get(), app.clock.now()) }),
    body: (surface, view) => {
      if (host()?.phase === "connected") return shown.reader.body(surface, view);
      // What it said last can be long gone.
      surface.line(1, { spans: [quiet(`   ${host()?.label ?? "The machine"} is not connected.`)] });
      return { above: 0, below: 0 };
    },
    foot: () => options.foot?.(shown.reader.about()) ?? [],
    get moves() {
      const { copy } = options;
      return {
        ...shown.reader.moves,
        ...(copy && { copy: () => copy(shown.handle.get()) }),
      };
    },
    close: () => shown.close(),
  };
}
