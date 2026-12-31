/** The line of a reading page: comments, replies, titles. What was begun is there again the next time, however it was left. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result } from "../../client/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { bold, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { halfWritten, type TextStore } from "../half-written.ts";
import type { App } from "../types.ts";

export interface Target {
  /** The same thing written again has the same key. */
  readonly key: string;
  /** What the text will do: `Reply to Lena`. */
  readonly label: string;
  readonly placeholder: string;
  readonly enter: string;
  /** What it changes. */
  readonly text?: string;
  readonly multiline?: boolean;
  /** Said when there is no text. Left out: the text may be empty. */
  readonly needed?: string;
  readonly send: (text: string) => Promise<Result>;
  readonly said: string;
  /** After it has arrived. */
  readonly after?: () => void;
}

export interface Writing {
  readonly target: () => Target | null;
  /** What the text will do, and as whom when that is worth saying: `Reply to Lena  as judo-club`. */
  readonly heading: () => ReadonlyArray<Span>;
  readonly line: () => LineState;
  readonly change: (line: LineState) => void;
  readonly begin: (target: Target) => void;
  /** Puts more behind what stands there. */
  readonly add: (text: string) => void;
  /** Something was written for it and not sent. */
  readonly isBegun: (key: string) => boolean;
  readonly leave: () => void;
  readonly send: () => Promise<void>;
}

const EMPTY = createLine();

/** The name of the half-written line. */
export const nameOf = (scope: string, key: string) => `pull:${scope}:${key}`;

export function createWriting(
  app: App,
  environmentId: EnvironmentId,
  scope: string,
  as: () => string,
): Writing {
  let target: Target | null = null;
  let line = EMPTY;
  let sending = false;
  const known = new Map<string, TextStore>();
  const storeOf = (key: string): TextStore => {
    const store = known.get(key) ?? halfWritten(app, environmentId, nameOf(scope, key));
    if (!known.has(key)) {
      known.set(key, store);
      // Until 0.3 it was in a file, and only what somebody left.
      const old = `writing:${scope}:${key}`;
      const before = app.kept.has(old) ? app.kept.read(old) : null;
      if (before !== null) {
        if (store.get() === "") store.set(before);
        app.kept.write(old, null);
      }
    }
    return store;
  };
  const save = () => {
    if (!target) return;
    const text = lineText(line);
    storeOf(target.key).set(text.trim() === "" || text === target.text ? "" : text);
  };

  return {
    target: () => target,
    heading: () => {
      if (target === null) return [];
      // What waits for the review goes out with it, not now.
      const whom = target.enter === "keep" ? "" : as();
      return [bold(target.label), quiet(whom === "" ? "" : `  ${whom}`)];
    },
    line: () => line,
    change: (next) => {
      line = next;
      save();
    },
    begin: (next) => {
      target = next;
      line = createLine({
        text: storeOf(next.key).get() || (next.text ?? ""),
        multiline: next.multiline !== false,
      });
      app.redraw();
    },
    add: (text) => {
      const before = lineText(line);
      const space = before === "" || /\s$/u.test(before) ? "" : " ";
      line = createLine({
        text: `${before}${space}${text}`,
        multiline: target?.multiline !== false,
      });
      save();
      app.redraw();
    },
    isBegun: (key) => storeOf(key).get() !== "",
    leave: () => {
      target = null;
      line = EMPTY;
      app.redraw();
    },
    send: async () => {
      const now = target;
      const text = lineText(line).trim();
      if (!now || sending) return;
      if (text === "" && now.needed !== undefined) {
        app.fail(now.needed);
        return;
      }
      // It stays on the disk until it has arrived, also when the program ends before that.
      sending = true;
      const done = await app.act(() => now.send(text), { say: now.said, busy: "Sending" });
      sending = false;
      if (!done) return;
      now.after?.();
      const isSame = target === now && lineText(line).trim() === text;
      if (isSame || target !== now) storeOf(now.key).set("");
      if (isSame) {
        target = null;
        line = EMPTY;
      }
      app.redraw();
    },
  };
}
