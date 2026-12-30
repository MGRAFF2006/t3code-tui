/** A list of what the connected machines have. With several machines each has a heading. */
import type { Host } from "../client/types.ts";
import type { Item, Row } from "../ui/blocks/list.ts";
import { createList, type RowList } from "./list.ts";
import type { App } from "./types.ts";

export interface MachineList extends RowList {
  readonly hosts: () => ReadonlyArray<Host>;
  /** The machine for the title, when there is only one. */
  readonly where: () => { readonly where?: string; readonly always?: boolean };
}

export const connectedHosts = (app: App) =>
  app.overview().hosts.filter(({ phase }) => phase === "connected");

export function createMachineList(
  app: App,
  options: {
    readonly id: string;
    readonly entries: (host: Host) => {
      /** Why there are no rows, or what one has to know about them. */
      readonly words: string | null;
      readonly items: ReadonlyArray<Item>;
      /** Its rows are still on their way. */
      readonly loading?: boolean;
    };
    /** Below all of them, once they are there. The bar would stay on it otherwise. */
    readonly last?: Item;
    /** What stands apart below that. */
    readonly below?: () => ReadonlyArray<Item>;
    /** Only these rows, without headings and folds. null: all of it. */
    readonly only?: () => ((item: Row) => boolean) | null;
    readonly enter: () => void;
    /** As in `createList`. */
    readonly atOnce?: () => boolean;
  },
): MachineList {
  const { id, entries, last, below, enter } = options;
  const hosts = () => connectedHosts(app);
  const items = (): ReadonlyArray<Item> => {
    const fits = options.only?.() ?? null;
    return fits === null ? every() : every().filter((item) => item.kind === "row" && fits(item));
  };
  const every = (): ReadonlyArray<Item> => {
    const several = hosts().length > 1;
    const all = hosts().flatMap((host): ReadonlyArray<Item> => {
      const { words, items: own } = entries(host);
      if (words === null) return several ? [{ kind: "heading", text: host.label }, ...own] : own;
      const text = several
        ? `${host.label}: ${words}`
        : `${words[0]!.toUpperCase()}${words.slice(1)}`;
      return [{ kind: "heading", text }, ...own];
    });
    const isWhole = hosts().length > 0 && !hosts().some((host) => entries(host).loading === true);
    return isWhole ? [...all, ...(last ? [last] : []), ...(below?.() ?? [])] : all;
  };
  return {
    ...createList(app, {
      id,
      items,
      empty: () =>
        hosts().length === 0
          ? "No machine is connected."
          : options.only?.() != null
            ? "Nothing here is called that."
            : "Nothing here yet.",
      enter,
      ...(options.atOnce && { atOnce: options.atOnce }),
    }),
    hosts,
    where: () => {
      const [only, ...others] = hosts();
      return only && others.length === 0
        ? { where: only.label, always: app.overview().hosts.length > 1 }
        : {};
    },
  };
}
