/** Links to files, threads and the like in a kept text as pieces again. T3's rules for that come after the first screen. */
import type { Document } from "../../ui/editor/document.ts";
import { fromText } from "../../ui/editor/document.ts";
import { withReferences } from "./references.ts";

type Rich = typeof import("../../ui/editor/convert.ts");
let rich: Rich | null = null;

export const loadPieces = async (): Promise<void> => {
  rich ??= await import("../../ui/editor/convert.ts");
};
export const richNow = (): Rich | null => rich;
export const withPieces = (text: string): Document =>
  withReferences(text, (part) => rich?.fromMessage(part) ?? fromText(part));
