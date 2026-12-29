/**
 * One file per thread and running client. A client writes only its own files, so two of them never
 * overwrite each other; what a closed or crashed client left is taken over by the next one.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-date -- runs before the Effect runtime exists
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import {
  clientIsRunning,
  fileName,
  listFiles,
  readText,
  removeFile,
  thisClient,
  writeText,
} from "./files.ts";
import { createSignal, type Source } from "./signal.ts";
import type { Signal } from "./types.ts";

const WRITE_EVERY_MS = 200;

interface StoredDraft {
  readonly key: string;
  readonly text: string;
  readonly updatedAt: number;
}

export interface Drafts {
  readonly open: (key: string) => Signal<string> & { set(text: string): void };
  /** Threads with a draft, as `environment:thread` keys. */
  readonly keys: Signal<ReadonlySet<string>>;
  readonly forget: (matches: (key: string) => boolean) => void;
  readonly flush: () => void;
}

function readDraft(path: string): StoredDraft | null {
  try {
    const value: unknown = JSON.parse(readText(path) ?? "null");
    if (typeof value !== "object" || value === null) return null;
    const { key, text, updatedAt } = value as Partial<Record<keyof StoredDraft, unknown>>;
    return typeof key === "string" && typeof text === "string" && typeof updatedAt === "number"
      ? { key, text, updatedAt }
      : null;
  } catch {
    return null;
  }
}

export function createDrafts(stateFolder: string, client = thisClient): Drafts {
  const folder = NodePath.join(stateFolder, "drafts");
  const own = (key: string) => NodePath.join(folder, `${fileName(key)}.${client}.json`);
  const open = new Map<string, Source<string>>();
  const unsaved = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const left = listFiles(folder, ".json").flatMap((path) => {
    const owner = NodePath.basename(path).split(".")[1] ?? "";
    if (owner !== client && clientIsRunning(owner)) return [];
    const draft = readDraft(path);
    return draft === null ? [] : [{ path, ...draft }];
  });
  const keys = createSignal<ReadonlySet<string>>(new Set(left.map((draft) => draft.key)));

  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const key of unsaved) {
      const text = open.get(key)?.get() ?? "";
      if (text === "") removeFile(own(key));
      else writeText(own(key), JSON.stringify({ key, text, updatedAt: Date.now() }));
      unsaved.delete(key);
    }
  };

  /** Takes over the newest draft a closed client left; older ones wait behind it. */
  const adopt = (key: string): string => {
    const candidates = left
      .filter((draft) => draft.key === key)
      .toSorted((a, b) => b.updatedAt - a.updatedAt);
    for (const draft of candidates) {
      left.splice(left.indexOf(draft), 1);
      if (draft.path === own(key)) return draft.text;
      try {
        NodeFS.renameSync(draft.path, own(key));
        return draft.text;
      } catch {
        // Another client took it over first.
      }
    }
    return "";
  };

  return {
    keys,
    flush,
    open: (key) => {
      let text = open.get(key);
      if (text === undefined) {
        text = createSignal(adopt(key));
        open.set(key, text);
      }
      const draft = text;
      return {
        get: draft.get,
        subscribe: draft.subscribe,
        set: (next) => {
          if (next === draft.get()) return;
          draft.set(next);
          if ((next !== "") !== keys.get().has(key)) {
            const nextKeys = new Set(keys.get());
            if (next === "") nextKeys.delete(key);
            else nextKeys.add(key);
            keys.set(nextKeys);
          }
          unsaved.add(key);
          // A cleared draft was sent; it must not come back after a crash.
          if (next === "") flush();
          else timer ??= setTimeout(flush, WRITE_EVERY_MS);
        },
      };
    },
    forget: (matches) => {
      for (const draft of left.filter((item) => matches(item.key))) {
        removeFile(draft.path);
        left.splice(left.indexOf(draft), 1);
      }
      for (const [key, text] of open) {
        if (!matches(key)) continue;
        text.set("");
        unsaved.delete(key);
        removeFile(own(key));
      }
      keys.set(new Set([...keys.get()].filter((key) => !matches(key))));
    },
  };
}
