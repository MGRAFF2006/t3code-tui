/** The line of a reading page: comments, replies, titles. What was begun and left is there again the next time. */
import type { Result } from "../../client/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { bold, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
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

export function createWriting(app: App, scope: string, as: () => string): Writing {
  let target: Target | null = null;
  let line = EMPTY;
  let sending = false;
  const nameOf = (key: string) => `writing:${scope}:${key}`;
  const known = new Map<string, string | null>();
  const begun = (key: string) => {
    if (!known.has(key)) known.set(key, app.kept.read(nameOf(key)));
    return known.get(key) ?? null;
  };
  const keep = (key: string, text: string | null) => {
    if (begun(key) === text) return;
    known.set(key, text);
    const problem = app.kept.write(nameOf(key), text);
    if (problem !== null) app.fail(problem);
  };
  const remember = () => {
    if (!target) return;
    const text = lineText(line);
    keep(target.key, text.trim() === "" || text === target.text ? null : text);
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
    },
    begin: (next) => {
      remember();
      target = next;
      line = createLine({
        text: begun(next.key) ?? next.text ?? "",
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
      app.redraw();
    },
    isBegun: (key) => begun(key) !== null,
    leave: () => {
      remember();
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
      // Kept until it has arrived, also when the program ends before that.
      remember();
      sending = true;
      const done = await app.act(() => now.send(text), { say: now.said, busy: "Sending" });
      sending = false;
      if (!done) return;
      now.after?.();
      const isSame = target === now && lineText(line).trim() === text;
      if (isSame || target !== now) keep(now.key, null);
      if (isSame) {
        target = null;
        line = EMPTY;
      }
      app.redraw();
    },
  };
}
