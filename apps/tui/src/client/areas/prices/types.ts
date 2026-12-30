/** What a model costs on a machine when T3 does not know it, or when somebody pays something else. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal } from "../../types.ts";

/** US dollars for a million tokens. null for the cache: like `input`. */
export interface Price {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number | null;
  readonly cacheWrite: number | null;
}

/** One of the two is there. */
export interface OwnPrice {
  /** As in `UsageState.models`, the name. */
  readonly model: string;
  readonly price: Price | null;
  /** Its usage and price are those of this model, such as for a preview or a second name. It is no row of its own then. */
  readonly countsAs: string | null;
}

export interface PricesState {
  readonly loading: boolean;
  /** Why none can be changed, if so. */
  readonly locked: string | null;
  readonly own: ReadonlyArray<OwnPrice>;
  /** T3 there is new enough for `countAs`. */
  readonly canCountAs: boolean;
}

/** They hold in every app that shows this machine. T3 does not say what its own price would be. */
export interface Prices extends Signal<PricesState> {
  set(model: string, price: Price): Promise<Result>;
  countAs(model: string, other: string): Promise<Result>;
  /** T3's own price counts again. */
  clear(model: string): Promise<Result>;
  close(): void;
}

export interface PriceArea {
  prices(environmentId: EnvironmentId): Prices;
}

/** Only free or more is a price. */
export const isPrice = ({ input, output, cacheRead, cacheWrite }: Price): boolean =>
  [input, output, cacheRead ?? 0, cacheWrite ?? 0].every(
    (value) => Number.isFinite(value) && value >= 0,
  );

/** Whether `model` counting as `other` would go round. T3 checks this only in its web app (`usagePriceTable.ts`). */
export function goesRound(own: ReadonlyArray<OwnPrice>, model: string, other: string): boolean {
  const next = new Map(own.map((one) => [one.model, one.countsAs]));
  next.set(model, other);
  const seen = new Set<string>();
  for (let at: string | null = model; at !== null; at = next.get(at) ?? null) {
    if (seen.has(at)) return true;
    seen.add(at);
  }
  return false;
}
