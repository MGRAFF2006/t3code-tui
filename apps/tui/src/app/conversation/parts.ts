/** Keeps the block of every item until something it shows changes, so a long thread costs nothing while one part grows. */
import type { Entry } from "../../client/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import type { Block } from "../../ui/types.ts";
import type { Item } from "./arrange.ts";
import type { BlockContext } from "./block-context.ts";
import { columnsOf, makeBlock, type Neighbours, variantOf } from "./blocks.ts";

export interface ItemPart extends Part {
  readonly item: Item;
}

interface Kept {
  readonly entry: Entry | null;
  readonly variant: string;
  readonly part: ItemPart;
}

const entryOf = (item: Item): Entry | null => ("entry" in item ? item.entry : null);

const canMark = (item: Item) =>
  item.kind !== "new" &&
  item.kind !== "fresh" &&
  item.kind !== "earlier" &&
  item.kind !== "stopped" &&
  !(item.kind === "entry" && item.entry.kind === "busy");

export function createParts(): (
  items: ReadonlyArray<Item>,
  context: BlockContext,
) => ReadonlyArray<ItemPart> {
  let known = new Map<string, Kept>();
  return (items, context) => {
    const next = new Map<string, Kept>();
    let head: { readonly key: string; readonly columns: Neighbours } | null = null;
    const parts = items.map((item) => {
      const before = known.get(item.key);
      const entry = entryOf(item);
      if (item.kind === "group" || item.kind === "agents")
        head = { key: item.key, columns: columnsOf(item, context.folder) };
      const columns: Neighbours =
        head !== null && item.parent === head.key ? head.columns : { column: 8, names: 0 };
      const variant = `${variantOf(item, context)}:${columns.column}:${columns.names}:${item.tight === true}:${context.clock}`;
      if (before && before.entry === entry && before.variant === variant) {
        const kept =
          before.part.item === item ? before : { ...before, part: { ...before.part, item } };
        next.set(item.key, kept);
        return kept.part;
      }
      const old: Block | undefined =
        before?.part.item.kind === item.kind ? before.part.block : undefined;
      const part: ItemPart = {
        item,
        block: makeBlock(item, context, columns, old),
        ...(item.tight && { tight: true }),
        markable: canMark(item),
        stop: item.kind === "entry" && entry?.kind === "message" && entry.from !== "agent",
      };
      next.set(item.key, { entry, variant, part });
      return part;
    });
    known = next;
    return parts;
  };
}
