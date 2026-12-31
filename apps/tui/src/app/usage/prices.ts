/** Prices of one's own: a model T3 knows no price for, or one somebody pays differently for. */
import type { OwnPrice, Price } from "../../client/areas/prices/types.ts";
import type { Result } from "../../client/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { keptOpen } from "../kept-open.ts";
import { connectedHosts } from "../machine-list.ts";
import { halfForm, startOver } from "../half-written.ts";
import type { App } from "../types.ts";

export const pricesOf = keptOpen((app, environmentId) => app.client.prices(environmentId));

/** Of all machines the page adds up. Where they differ, the first one counts for what is shown. */
export function ownPrices(app: App): ReadonlyMap<string, OwnPrice> {
  const all = new Map<string, OwnPrice>();
  for (const { environmentId } of connectedHosts(app))
    for (const own of pricesOf(app, environmentId).get().own)
      if (!all.has(own.model)) all.set(own.model, own);
  return all;
}

/** T3 takes the same: a point or a comma, and never less than nothing. */
export function readPrice(text: string): number | null {
  const typed = text.trim().replace(/^\$/u, "").trim().replace(",", ".");
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/u.test(typed) ? Number(typed) : null;
}
const dollars = (value: number) => {
  const [whole = "0", cents = ""] = String(value).split(".");
  return `$${whole}.${cents.padEnd(2, "0")}`;
};
export const priceWords = ({ price, countsAs }: OwnPrice): string =>
  price === null
    ? `counts as ${countsAs ?? ""}`
    : `${dollars(price.input)} in, ${dollars(price.output)} out`;

/** On every machine, and says of which one it did not work. */
async function everywhere(
  app: App,
  work: (prices: ReturnType<typeof pricesOf>) => Promise<Result>,
): Promise<Result> {
  const hosts = connectedHosts(app);
  const results = await Promise.all(
    hosts.map(async (host) => ({ host, result: await work(pricesOf(app, host.environmentId)) })),
  );
  const failed = results.flatMap(({ host, result }) =>
    result.ok ? [] : [hosts.length > 1 ? `${host.label}: ${result.message}` : result.message],
  );
  return failed.length === 0 ? { ok: true } : { ok: false, message: failed.join(" ") };
}
/** Each machine counts what was used there, so one that is away goes on with the price it has. */
const missedBy = (app: App): string => {
  const away = app
    .overview()
    .hosts.filter(({ phase }) => phase !== "connected")
    .map(({ label }) => label);
  return away.length === 0
    ? ""
    : ` ${away.join(" and ")} ${away.length === 1 ? "is away and does" : "are away and do"} not know it.`;
};
const put = (app: App, model: string, own: OwnPrice | undefined): Promise<Result> =>
  everywhere(app, (prices) => {
    if (own?.price != null) return prices.set(model, own.price);
    return own?.countsAs != null ? prices.countAs(model, own.countsAs) : prices.clear(model);
  });

/** Back to what T3 knows itself. */
export function clearPrice(app: App, model: string, changed: () => void): void {
  const before = ownPrices(app).get(model);
  void app
    .act(() => put(app, model, undefined), {
      say: `${model} has the usual price again.${missedBy(app)} ^Z undoes`,
      undo: () => put(app, model, before),
    })
    .then((ok) => {
      if (ok) changed();
    });
}

const FIELDS: ReadonlyArray<readonly [key: keyof Price, name: string]> = [
  ["input", "Input"],
  ["output", "Output"],
  ["cacheRead", "From the cache"],
  ["cacheWrite", "Into the cache"],
];
const NEEDED: ReadonlySet<keyof Price> = new Set(["input", "output"]);

export function openPrice(
  app: App,
  model: string,
  others: () => ReadonlyArray<string>,
  /** T3 has a price of its own for it. */
  known: boolean,
  changed: () => void,
): void {
  const before = ownPrices(app).get(model);
  type Prices = Partial<Record<keyof Price, number | null>>;
  const half = halfForm<Prices & { readonly countsAs: string | null }>(app, `price:${model}`, {
    ...before?.price,
    countsAs: before?.countsAs ?? null,
  });
  const locked = connectedHosts(app)
    .map(({ environmentId }) => pricesOf(app, environmentId).get().locked)
    .find((reason) => reason !== null);
  if (locked != null) {
    app.fail(locked);
    return;
  }

  const askPrice = (key: keyof Price, name: string) => {
    const now = half.get()[key];
    app.open({
      kind: "ask",
      title: `${name} of ${model}`,
      about: `US dollars for a million tokens. ${NEEDED.has(key) ? "0 is free." : "Empty: like input."}`,
      text: now == null ? "" : String(now),
      placeholder: "0.30",
      enter: "keep",
      run: (typed) => {
        if (typed.trim() === "" && !NEEDED.has(key)) half.set({ [key]: null });
        else {
          const value = readPrice(typed);
          if (value === null) return "Write a number like 0.30.";
          half.set({ [key]: value });
        }
        app.redraw();
        return null;
      },
    });
  };
  const askOther = () =>
    app.open({
      kind: "pick",
      title: `${model} counts as`,
      placeholder: "Type to filter, or the whole id of another model",
      rows: (query) => {
        const typed = query.trim();
        const known = others().filter(
          (one) => one !== model && one.toLowerCase().includes(typed.toLowerCase()),
        );
        const use = (next: string | null) => () => {
          half.set({ countsAs: next });
          app.redraw();
        };
        return [
          ...(typed === "" ? [{ key: "itself", title: "itself", run: use(null) }] : []),
          ...known.map((one) => ({ key: `model:${one}`, title: one, run: use(one) })),
          ...(typed !== "" && !known.includes(typed) && typed !== model
            ? [{ key: "typed", title: typed, note: "another model", run: use(typed) }]
            : []),
        ];
      },
    });
  const save = async () => {
    const { input, output, cacheRead = null, cacheWrite = null, countsAs } = half.get();
    let next: OwnPrice;
    if (countsAs !== null) next = { model, price: null, countsAs };
    else if (input == null || output == null) {
      app.fail("It needs a price for input and one for output.");
      return;
    } else next = { model, price: { input, output, cacheRead, cacheWrite }, countsAs: null };
    const isHere = app.here();
    const done = await app.act(() => put(app, model, next), {
      say: `${model} ${countsAs === null ? "has its price" : `counts as ${countsAs}`}. The costs follow.${missedBy(app)}`,
      undo: () => put(app, model, before),
      busy: "Keeping the price",
      inForm: true,
    });
    if (!done) return;
    half.clear();
    if (isHere()) app.closeSheets();
    changed();
  };
  const wordsOf = (key: keyof Price) => {
    const values = half.get();
    const value = values[key];
    if (value != null) return dollars(value);
    if (known && before?.price == null && FIELDS.every(([each]) => values[each] === undefined))
      return "as T3 knows it";
    return NEEDED.has(key) ? "not set" : "like input";
  };
  app.open({
    kind: "form",
    title: `What does ${model} cost?`,
    rows: () => {
      const { countsAs } = half.get();
      return [
        ...FIELDS.map(([key, name], index) => ({
          ...formRow(
            key,
            name,
            wordsOf(key),
            index === 0 && countsAs === null ? "for a million tokens" : undefined,
          ),
          disabled: countsAs === null ? null : `that of ${countsAs}`,
          writes: true,
          run: () => askPrice(key, name),
        })),
        { ...formRow("as", "Counts as", countsAs ?? "itself"), run: askOther },
        ...startOver(app, half),
        { ...formAction("save", "Save"), run: () => void save() },
      ];
    },
  });
}

export interface Fetched {
  readonly models: number;
  readonly at: number | null;
}

/** Has every machine get the newest prices. Returns what came of it, or null when none could. */
export async function fetchPrices(app: App): Promise<Fetched | null> {
  const hosts = connectedHosts(app);
  const answers = await app.busy(
    "Fetching prices",
    Promise.all(hosts.map(({ environmentId }) => app.client.refreshPrices(environmentId))),
  );
  const good = answers.flatMap((answer) => (answer.ok ? [answer] : []));
  const bad = answers.flatMap((answer, index) =>
    answer.ok ? [] : [`${hosts.length > 1 ? `${hosts[index]!.label}: ` : ""}${answer.message}`],
  );
  if (bad.length > 0) app.fail(bad.join(" "));
  const [first] = good;
  if (!first) return null;
  const models = Math.max(...good.map((answer) => answer.models));
  if (bad.length === 0) app.say(`T3 knows the prices of ${models} models now.`);
  return { models, at: first.fetchedAt };
}
