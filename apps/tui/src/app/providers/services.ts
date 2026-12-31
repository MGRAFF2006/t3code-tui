/** Services beside the agents, as two folds below them: who writes short texts, and who knows what is left of a subscription. */
import type {
  GeneratorPreset,
  Generators,
  LimitSources,
  NewService,
  Service,
} from "../../client/areas/services/types.ts";
import type { NewSecret } from "../../client/areas/agent-settings/types.ts";
import type { Host, Result } from "../../client/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { confirmed } from "../confirm.ts";
import { count } from "../format.ts";
import { keptOpen } from "../kept-open.ts";
import { connectedHosts } from "../machine-list.ts";
import { halfForm, startOver } from "../half-written.ts";
import { askSecret, DOTS, secretWords } from "../secrets/ask.ts";
import type { Action, App } from "../types.ts";

type Any = Service<string>;
/** One sort of them. `Kind` only matters where one is made, and there each sort asks for its own. */
interface Sort {
  readonly key: "generators" | "sources";
  readonly title: string;
  readonly noun: string;
  readonly add: string;
  readonly about: string;
  readonly keyName: string;
  readonly live: (app: App, host: Host) => Live;
}
/** What both have in common. */
interface Live {
  readonly get: () => { readonly items: ReadonlyArray<Any>; readonly locked: string | null };
  readonly save: (id: string | null, next: NewService<never>) => Promise<Result>;
  readonly setOn: (id: string, on: boolean) => Promise<Result>;
  readonly remove: (id: string) => Promise<Result>;
}

const generatorsOn = keptOpen<Generators>((app, id) => app.client.generators(id));
const sourcesOn = keptOpen<LimitSources>((app, id) => app.client.limitSources(id));
const GENERATORS: Sort = {
  key: "generators",
  title: "Text generators",
  noun: "text generator",
  add: "Add text generator",
  about: "Writes titles and commit messages. No thread runs on it.",
  keyName: "API key",
  live: (app, { environmentId }) => generatorsOn(app, environmentId),
};
const SOURCES: Sort = {
  key: "sources",
  title: "Usage sources",
  noun: "usage source",
  add: "Add usage source",
  about: "Knows what is left of a subscription. Usage shows it.",
  keyName: "management key",
  live: (app, { environmentId }) => sourcesOn(app, environmentId),
};
const SORTS = [GENERATORS, SOURCES] as const;

export interface Marked {
  readonly sort: Sort;
  readonly host: Host;
  readonly one: Any;
}

const keyOf = ({ sort, host, one }: Marked) => `${sort.key}:${host.environmentId}:${one.id}`;

export interface ServiceRows {
  readonly items: () => ReadonlyArray<Item>;
  readonly at: (mark: string | null) => Marked | null;
  /** What Enter does on this row, or null when it is none of these. */
  readonly enter: (
    mark: string | null,
  ) => { readonly words: string; readonly run: () => void } | null;
  readonly foot: (mark: string | null) => ReadonlyArray<Span> | null;
  readonly failed: () => number;
}

/** `looks`: somebody looks for one, so nothing stays behind a fold. */
export function createServiceRows(app: App, looks: () => boolean): ServiceRows {
  /** Only what somebody opened or closed. Until then a part is open while something in it failed. */
  const chosen = new Map<string, boolean>();
  const all = (sort: Sort): ReadonlyArray<Marked> =>
    connectedHosts(app).flatMap((host) =>
      sort
        .live(app, host)
        .get()
        .items.map((one) => ({ sort, host, one })),
    );
  const isBad = ({ one }: Marked) => one.on && one.problem !== null;
  const isOpen = (sort: Sort) => looks() || (chosen.get(sort.key) ?? all(sort).some(isBad));
  const at = (mark: string | null) =>
    SORTS.flatMap(all).find((marked) => keyOf(marked) === mark) ?? null;
  const edge = ({ host, one }: Marked): Span => {
    if (!one.on) return quiet("Off");
    if (one.problem !== null) return inked("Could not be read", "failed");
    if (one.key.kind === "none") return { text: "No key" };
    return {
      text:
        one.key.kind === "stored"
          ? "Key kept"
          : `Key ${secretWords(app, host.environmentId, one.key)}`,
    };
  };
  const foldOf = (mark: string | null) => SORTS.find(({ key }) => `fold:${key}` === mark);
  const adds = (mark: string | null) => SORTS.find(({ key }) => `add:${key}` === mark);
  return {
    items: () => {
      const several = connectedHosts(app).length > 1;
      return SORTS.flatMap((sort): ReadonlyArray<Item> => {
        const rows = all(sort);
        const open = isOpen(sort);
        return [
          {
            kind: "fold",
            key: `fold:${sort.key}`,
            label: open || rows.length === 0 ? sort.title : count(rows.length, sort.noun),
            open,
          },
          ...(open
            ? [
                ...rows.map((marked): Item => ({
                  kind: "row",
                  key: keyOf(marked),
                  icon: isBad(marked) ? icon("failed") : marked.one.on ? icon("done") : null,
                  title: marked.one.name,
                  note: several ? marked.host.label : undefined,
                  tone: marked.one.on ? "normal" : "quiet",
                  columns: [quiet(""), edge(marked)],
                })),
                {
                  kind: "row" as const,
                  key: `add:${sort.key}`,
                  icon: null,
                  title: sort.add,
                  tone: "quiet" as const,
                  columns: [],
                },
              ]
            : []),
        ];
      });
    },
    at,
    enter: (mark) => {
      const fold = foldOf(mark);
      if (fold)
        return {
          words: isOpen(fold) ? "close" : "open",
          run: () => {
            chosen.set(fold.key, !isOpen(fold));
            app.redraw();
          },
        };
      const sort = adds(mark);
      if (sort) return { words: "add one", run: () => addService(app, sort) };
      const marked = at(mark);
      return (
        marked && {
          words: "change",
          run: () => openForm(app, marked.sort, marked.host, marked.one),
        }
      );
    },
    foot: (mark) => {
      const about = (foldOf(mark) ?? adds(mark))?.about;
      if (about !== undefined) return [quiet(about)];
      const marked = at(mark);
      if (!marked) return null;
      const { one } = marked;
      return one.on && one.problem !== null ? [inked(one.problem, "woke")] : [quiet(one.address)];
    },
    failed: () => SORTS.flatMap(all).filter(isBad).length,
  };
}

const NO_KEY = "none";

/** A new one, or one that is there. The machine tries a new address or key before it keeps it. */
function openForm(
  app: App,
  sort: Sort,
  host: Host,
  before: Any | null,
  start: Pick<GeneratorPreset, "kind" | "address"> | { kind: string; address: string } = {
    kind: before?.kind ?? "",
    address: before?.address ?? "",
  },
): void {
  const live = sort.live(app, host);
  const { locked } = live.get();
  if (locked !== null) {
    app.fail(locked);
    return;
  }
  const half = halfForm(
    app,
    `${sort.key}:${host.environmentId}:${before?.id ?? `new ${start.kind}`}`,
    { label: before?.label ?? "", address: start.address },
  );
  let key: NewSecret | undefined;
  /** T3 never sends a kept key to another address, so it does not go along. */
  const isLost = () =>
    before !== null && before.key.kind !== "none" && half.get().address !== before.address && !key;
  const keyWords = () => {
    if (key)
      return "value" in key
        ? DOTS
        : secretWords(app, host.environmentId, { kind: "reference", ...key });
    if (isLost() || !before || before.key.kind === "none") return NO_KEY;
    return before.key.kind === "stored" ? "kept" : secretWords(app, host.environmentId, before.key);
  };
  const ask = (title: string, text: string, placeholder: string, take: (text: string) => void) =>
    app.open({
      kind: "ask",
      title,
      text,
      placeholder,
      enter: "keep",
      run: (typed) => {
        take(typed.trim());
        app.redraw();
        return null;
      },
    });
  const save = async () => {
    const { label, address } = half.get();
    const next = { kind: start.kind, address, label, ...(key && { key }) };
    const name = label || before?.name || address;
    const done = await app.act(() => live.save(before?.id ?? null, next as NewService<never>), {
      say: before ? `${name} is kept.` : addedWords(sort, name),
      busy: sort.key === "generators" ? `Asking ${name} for its models` : `Keeping ${name}`,
      inForm: true,
    });
    if (!done) return;
    key = undefined;
    half.clear();
    app.closeSheets();
  };
  const tryIt = () => {
    if (before)
      void app
        .busy(`Asking ${before.name}`, generatorsOn(app, host.environmentId).test(before.id))
        .then((answer) => {
          if (answer.ok) app.say(`${answer.model ?? before.name} answered.`);
          else app.fail(answer.message);
        });
  };
  app.open({
    kind: "form",
    title: before?.name ?? sort.add.replace("Add", "New"),
    closed: () => {
      key = undefined;
    },
    rows: () => [
      {
        ...formRow("address", "Address", half.get().address || "not written yet"),
        writes: true,
        run: () =>
          ask("Address", half.get().address, "http://ollama.lan:11434/v1", (text) => {
            // What was typed for the old address is not meant for the new one either.
            if (text !== half.get().address) key = undefined;
            half.set({ address: text });
          }),
      },
      {
        ...formRow(
          "key",
          "Key",
          keyWords(),
          isLost() ? "a kept key goes to no new address" : undefined,
        ),
        run: () =>
          askSecret(app, {
            environmentId: host.environmentId,
            name: sort.keyName,
            takesReference: true,
            take: (secret) => {
              key = secret;
              app.redraw();
            },
          }),
      },
      {
        ...formRow("name", "Name", half.get().label || "as its address says"),
        writes: true,
        run: () =>
          ask("Name", half.get().label, before?.name ?? "Club server", (text) => {
            half.set({ label: text });
          }),
      },
      ...(before && sort.key === "generators"
        ? [
            {
              ...formRow("try", "Try it", "a model answers once, for a fraction of a cent"),
              run: tryIt,
            },
          ]
        : []),
      ...startOver(app, half),
      { ...formAction("save", before ? "Save" : "Add it"), run: () => void save() },
    ],
  });
}

const addedWords = ({ key }: Sort, name: string) =>
  key === "generators"
    ? `${name} is added. ^K “Text generation model” chooses it.`
    : `${name} is added. Usage shows what it knows.`;

async function addGenerator(app: App, host: Host): Promise<void> {
  const live = generatorsOn(app, host.environmentId);
  const presets = await app.client.generatorPresets();
  const take = (preset: GeneratorPreset) => {
    // A known one only lacks its key.
    if (preset.address === "" || !preset.needsKey) openForm(app, GENERATORS, host, null, preset);
    else
      askSecret(app, {
        environmentId: host.environmentId,
        name: `${preset.name} key`,
        takesReference: true,
        take: (key) =>
          app.enter(
            () => live.save(null, { kind: preset.kind, address: preset.address, label: "", key }),
            {
              say: addedWords(GENERATORS, preset.name),
              busy: `Asking ${preset.name} for its models`,
            },
          ),
      });
  };
  app.open({
    kind: "choose",
    title: "Who is to write short texts?",
    answers: presets.map((preset, index) => ({
      key: String(index + 1),
      label: preset.address === "" ? "Your own address" : preset.name,
      note: preset.address === "" ? "a server that speaks like OpenAI" : preset.address,
      run: () => take(preset),
    })),
  });
}

const addSource = (app: App, host: Host) =>
  app.open({
    kind: "choose",
    title: "What knows your limits?",
    answers: [
      {
        key: "1",
        label: "A CLIProxyAPI hub",
        note: "with its management key",
        run: () => openForm(app, SOURCES, host, null, { kind: "cliproxy", address: "" }),
      },
      {
        key: "2",
        label: "An address in T3's format",
        run: () => openForm(app, SOURCES, host, null, { kind: "http", address: "" }),
      },
    ],
  });

function addService(app: App, sort: Sort): void {
  const add = (host: Host) => {
    const { locked } = sort.live(app, host).get();
    if (locked !== null) app.fail(locked);
    else if (sort.key === "sources") addSource(app, host);
    else void addGenerator(app, host);
  };
  const hosts = connectedHosts(app);
  const [only, ...others] = hosts;
  if (!only) return;
  if (others.length === 0) {
    add(only);
    return;
  }
  app.open({
    kind: "pick",
    title: "On which machine?",
    placeholder: "Type to filter",
    rows: (query) =>
      hosts
        .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
        .map((host) => ({ key: host.environmentId, title: host.label, run: () => add(host) })),
  });
}
export const brokenSources = (app: App) =>
  connectedHosts(app).flatMap((host) =>
    SOURCES.live(app, host)
      .get()
      .items.flatMap((one) =>
        one.on && one.problem !== null
          ? [{ key: keyOf({ sort: SOURCES, host, one }), name: one.name, problem: one.problem }]
          : [],
      ),
  );
export const addTextGenerator = (app: App) => addService(app, GENERATORS);

function turn(app: App, { sort, host, one }: Marked): void {
  const live = sort.live(app, host);
  void app.act(() => live.setOn(one.id, !one.on), {
    say: `${one.name} is ${one.on ? "off" : "on"}.`,
    undo: () => live.setOn(one.id, one.on),
  });
}

function remove(app: App, { sort, host, one }: Marked): void {
  confirmed(
    app,
    `Remove ${one.name} from ${host.label}?`,
    sort.key === "generators"
      ? "Its key goes too. Where it is the text generation model, another one has to be chosen."
      : "Its key goes too, and Usage no longer shows what it knows.",
    "Remove it",
    () =>
      void app.act(() => sort.live(app, host).remove(one.id), {
        say: `${one.name} is removed.`,
      }),
  );
}

/** For the marked one of them. `at` finds it on the page that is open. */
export const serviceActions = (at: (app: App) => Marked | null): ReadonlyArray<Action> => {
  const when = (app: App) => {
    const marked = at(app);
    return marked !== null && (marked.sort.live(app, marked.host).get().locked ?? true);
  };
  const run = (work: (app: App, marked: Marked) => void) => (app: App) => {
    const marked = at(app);
    if (marked) work(app, marked);
  };
  return [
    {
      id: "services.turn",
      name: (app) => (at(app)?.one.on === false ? "Turn it on" : "Turn it off"),
      keys: ["v"],
      where: ["providers"],
      on: "service",
      hint: (app) => (at(app)?.one.on === false ? "on" : "off"),
      help: "turn a text generator or usage source off or on",
      when,
      run: run(turn),
    },
    {
      id: "services.remove",
      name: "Remove it",
      keys: ["x"],
      where: ["providers"],
      on: "service",
      hint: "remove",
      help: "remove a text generator or usage source",
      danger: true,
      when,
      run: run(remove),
    },
    {
      id: "services.addGenerator",
      name: "Add text generator",
      terms: [
        "openai",
        "openrouter",
        "anthropic",
        "ollama",
        "titles",
        "commit messages",
        "api key",
      ],
      when: (app) => connectedHosts(app).length > 0,
      run: addTextGenerator,
    },
    {
      id: "services.addSource",
      name: "Add usage source",
      terms: ["cliproxy", "hub", "quota", "limits"],
      when: (app) => connectedHosts(app).length > 0,
      run: (app) => addService(app, SOURCES),
    },
  ];
};
