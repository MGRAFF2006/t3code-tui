/** Keeps blocks while their entry stays the same. Blocks themselves keep their rows per width. */
import type { Block } from "../types.ts";

export interface BlockCache<B extends Block = Block> {
  /**
   * The block of an entry. `make` runs only for a new revision and gets the block of the last one, which a growing text
   * updates and returns.
   */
  get(key: string, revision: number, make: (previous: B | undefined) => B): B;
  clear(): void;
}

export function createBlockCache<B extends Block = Block>(limit = 4000): BlockCache<B> {
  const kept = new Map<string, { readonly revision: number; readonly block: B }>();
  return {
    get(key, revision, make) {
      const known = kept.get(key);
      if (known?.revision === revision) return known.block;
      const block = make(known?.block);
      kept.delete(key);
      kept.set(key, { revision, block });
      if (kept.size > limit) kept.delete(kept.keys().next().value!);
      return block;
    },
    clear: () => kept.clear(),
  };
}
