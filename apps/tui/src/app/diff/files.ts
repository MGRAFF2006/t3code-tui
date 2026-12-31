/** The files of one diff: loads their patches when they are looked at, and keeps what is open. */
import type { Diff, DiffFile, DiffSource, DiffState } from "../../client/areas/diffs/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { createDiff, type DiffBlock, type DiffItem } from "../../ui/text/diff.ts";
import { remembered } from "../remembered.ts";
import type { App } from "../types.ts";
import { type Comment, placeComments } from "./comments.ts";
import { type More, NO_MORE, WHOLE, withMore } from "./context.ts";
import { type FileView, joinFiles, type Row, rowsOfFile } from "./rows.ts";

/** So many changed lines are open at the start. More would bury the list of files. */
const OPEN_LINES = 600;
const OPEN_FILES = 20;
const AT_ONCE = 4;
const MORE_LINES = 20;

interface Kept {
  patch: string | null;
  /** The state of the diff the patch belongs to. */
  round: number;
  loading: boolean;
  problem: string | null;
  more: More;
  /** The whole file as it is now, for lines around the changes. */
  text: string | null;
  block: DiffBlock | null;
  /** Which part of the patch each shown part begins with. null: they are the same. */
  parts: ReadonlyArray<number> | null;
}
interface Drawn {
  readonly view: FileView;
  readonly rows: ReadonlyArray<Row>;
}

export interface Files {
  readonly state: () => DiffState;
  readonly rows: (width: number) => ReadonlyArray<Row>;
  readonly find: (id: string) => DiffFile | null;
  /** After a filter by repository. */
  readonly list: () => ReadonlyArray<DiffFile>;
  readonly item: (id: string, index: number) => DiffItem | null;
  readonly items: (id: string) => ReadonlyArray<DiffItem>;
  readonly isOpen: (id: string) => boolean;
  readonly setOpen: (id: string, open: boolean) => void;
  readonly setAll: (open: boolean) => void;
  /** Loads the patch if it is not there. null when it cannot be read. */
  readonly patch: (id: string) => Promise<string | null>;
  readonly loadAll: () => Promise<void>;
  readonly pending: () => number;
  /** Shows more lines above a part, or below the last one. Resolves to why that is not possible. */
  readonly expand: (id: string, where: { readonly part: number } | "all") => Promise<string | null>;
  readonly comments: (id: string) => ReadonlyMap<number, ReadonlyArray<Comment>>;
  /** When the list of files is there, or why it is not. */
  readonly loaded: () => Promise<void>;
  readonly refresh: () => void;
  readonly close: () => void;
}

export interface FilesHost {
  readonly comments: () => ReadonlyArray<Comment>;
  readonly isOut: (file: DiffFile) => boolean;
  readonly repository: () => string | null;
  readonly notes: () => ReadonlyArray<string>;
  /** The files may have changed since, so nothing but the patch is known about them. */
  readonly older: () => boolean;
  /** The lines of a file changed their places. */
  readonly moved: (id: string, to: (item: number) => number | null) => void;
}

const NO_COMMENTS: ReadonlyMap<number, ReadonlyArray<Comment>> = new Map();

/** Where an item of the old lines is in the new ones: the same line, else the nearest that says the same. */
function mover(before: ReadonlyArray<DiffItem>, after: ReadonlyArray<DiffItem>) {
  return (index: number): number | null => {
    const item = before[index];
    if (!item || after.length === 0) return null;
    const exact = after.findIndex(
      (each) =>
        each.kind === item.kind &&
        each.before === item.before &&
        each.after === item.after &&
        each.text === item.text,
    );
    if (exact >= 0) return exact;
    let nearest: number | null = null;
    after.forEach((each, at) => {
      if (each.kind !== item.kind || each.text !== item.text) return;
      if (nearest === null || Math.abs(at - index) < Math.abs(nearest - index)) nearest = at;
    });
    return nearest ?? Math.min(index, after.length - 1);
  };
}

/** Why a file has no lines to show. */
function wordsFor(file: DiffFile, patch: string): string {
  if (file.change === "renamed") return "Only the name changed.";
  if (/^(?:Binary files |GIT binary patch)/mu.test(patch)) return "Not a text file.";
  if (/^old mode /mu.test(patch)) return "Only the permissions of the file changed.";
  if (file.change === "added") return "The file is empty.";
  return file.change === "deleted" ? "The file was empty." : "There are no lines to show.";
}

export function createFiles(app: App, ref: ThreadRef, source: DiffSource, host: FilesHost): Files {
  const settings = app.settings();
  const diff: Diff = app.client.diff(ref, source, {
    ignoreWhitespace: settings.diffIgnoreWhitespace,
  });
  const kept = new Map<string, Kept>();
  const chosen = new Map<string, boolean>();
  const drawn = new Map<string, ReturnType<typeof remembered<Drawn>>>();
  const waiting: Array<() => void> = [];
  let automatic: ReadonlySet<string> = new Set();
  let running = 0;
  let round = 0;
  let closed = false;
  const join = remembered<ReadonlyArray<Row>>();

  const list = () => {
    const only = host.repository();
    const { files } = diff.get();
    return only === null ? files : files.filter((file) => (file.repository ?? "") === only);
  };
  const find = (id: string) => diff.get().files.find((file) => file.id === id) ?? null;
  const isOpen = (id: string) => chosen.get(id) ?? automatic.has(id);

  const chooseOpen = () => {
    const start = app.settings().diffFiles;
    const next = new Set<string>();
    let lines = 0;
    for (const file of diff.get().files) {
      lines += file.additions + file.deletions;
      if (start === "closed") break;
      if (start === "some" && next.size > 0 && (lines > OPEN_LINES || next.size >= OPEN_FILES))
        break;
      if (start === "some" && file.additions + file.deletions > OPEN_LINES) continue;
      next.add(file.id);
    }
    automatic = next;
  };

  const show = (id: string, entry: Kept) => {
    const before = entry.block;
    const patch = entry.patch ?? "";
    const more = entry.text === null ? null : withMore(patch, entry.text, entry.more);
    if (more === null) entry.more = NO_MORE;
    entry.parts = more?.parts ?? null;
    const { diffLayout } = app.settings();
    entry.block = createDiff(id, more?.patch ?? patch, {
      path: find(id)?.path ?? "",
      ...(diffLayout !== "auto" && { split: diffLayout === "split" }),
    });
    if (before) host.moved(id, mover(before.items, entry.block.items));
  };
  const next = () => {
    while (running < AT_ONCE) {
      const work = waiting.shift();
      if (!work) return;
      running += 1;
      work();
    }
  };
  const loads = new Map<string, Promise<Kept>>();
  /** Reads the patch once for each state of the diff. The old lines stay until the new ones are there. */
  const load = (id: string): Promise<Kept> => {
    const entry = kept.get(id) ?? {
      patch: null,
      round: -1,
      loading: false,
      problem: null,
      more: NO_MORE,
      text: null,
      block: null,
      parts: null,
    };
    kept.set(id, entry);
    if (entry.round === round && !entry.loading) return Promise.resolve(entry);
    const known = loads.get(id);
    if (known && entry.round === round) return known;
    entry.round = round;
    entry.loading = true;
    const mine = round;
    const work = new Promise<Kept>((resolve) => {
      waiting.push(() => {
        void diff.patch(id).then((read) => {
          running -= 1;
          next();
          if (!closed && entry.round === mine) {
            entry.loading = false;
            entry.problem = read.ok ? null : read.message;
            if (read.ok && (read.text !== entry.patch || entry.block === null)) {
              entry.patch = read.text;
              entry.text = null;
              entry.more = NO_MORE;
              show(id, entry);
            }
            app.redraw("data");
          }
          resolve(entry);
        });
      });
    });
    loads.set(id, work);
    next();
    return work;
  };

  let wasLoading = true;
  let firstList = true;
  const stop = diff.subscribe(() => {
    const { loading, files } = diff.get();
    if (wasLoading && !loading) {
      round += 1;
      if (firstList && files.length > 0) {
        firstList = false;
        chooseOpen();
      }
      const ids = new Set(files.map((file) => file.id));
      for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id);
    }
    wasLoading = loading;
    app.redraw("data");
  });
  // The fake answers at once, before anybody could subscribe.
  if (!diff.get().loading) {
    wasLoading = false;
    firstList = false;
    chooseOpen();
  }

  const commentsOf = (id: string) => {
    const file = find(id);
    const block = kept.get(id)?.block;
    const all = host.comments().filter((comment) => comment.path === file?.path);
    return !block || all.length === 0 ? NO_COMMENTS : placeComments(block.items, all);
  };
  const viewOf = (file: DiffFile): FileView => {
    const open = isOpen(file.id);
    if (open) void load(file.id);
    const entry = kept.get(file.id);
    const block = entry?.block ?? null;
    const words =
      entry?.problem != null && block === null
        ? entry.problem
        : block === null
          ? "Loading"
          : block.items.every((item) => item.kind === "note")
            ? wordsFor(file, entry?.patch ?? "")
            : null;
    return {
      file,
      open,
      block,
      words,
      comments: open ? commentsOf(file.id) : NO_COMMENTS,
      out: host.isOut(file),
    };
  };

  return {
    state: diff.get,
    list,
    find,
    isOpen,
    comments: commentsOf,
    rows: (width) => {
      const all = host.comments();
      const parts = list().map((file) => {
        const entry = kept.get(file.id);
        const open = isOpen(file.id);
        // Files change their identity when anything about them did.
        const by = [
          file,
          open,
          entry?.block,
          entry?.loading,
          entry?.problem,
          entry?.round === round || !open,
          host.isOut(file),
          all,
          width,
        ];
        const draw = drawn.get(file.id) ?? remembered();
        drawn.set(file.id, draw);
        return draw(by, () => {
          const view = viewOf(file);
          return { view, rows: rowsOfFile(view, width) };
        });
      });
      const notes = host.notes();
      return join([...parts, ...notes, width], () => joinFiles(parts, notes, width));
    },
    items: (id) => kept.get(id)?.block?.items ?? [],
    item: (id, index) => kept.get(id)?.block?.items[index] ?? null,
    setOpen: (id, open) => {
      chosen.set(id, open);
      app.redraw();
    },
    setAll: (open) => {
      for (const file of list()) chosen.set(file.id, open);
      app.redraw();
    },
    patch: async (id) => (await load(id)).patch,
    loadAll: async () => {
      await Promise.all(list().map((file) => load(file.id)));
    },
    pending: () => [...kept.values()].filter((entry) => entry.loading).length,
    expand: async (id, where) => {
      const file = find(id);
      if (!file) return null;
      if (host.older())
        return "T3 has this file only as it is now, and these changes are older than that.";
      if (file.change === "deleted") return "The file is gone, so there are no other lines.";
      const entry = await load(id);
      if (entry.text === null) {
        const path = file.repository === null ? file.path : `${file.repository}/${file.path}`;
        const read = await app.client.readFile(ref, path);
        if (!read.ok) return read.message;
        if (read.file.text === null) return "This is not a text file.";
        entry.text = read.file.text;
      }
      const { above, below } = entry.more;
      const part = where === "all" ? 0 : (entry.parts?.[where.part] ?? where.part);
      const more: More =
        where === "all"
          ? { above: new Map(entry.block?.items.map((_, index) => [index, WHOLE])), below: WHOLE }
          : { above: new Map(above).set(part, (above.get(part) ?? 0) + MORE_LINES), below };
      if (withMore(entry.patch ?? "", entry.text, more) === null) {
        entry.text = null;
        return "The file changed since then, so the lines around it are not known any more.";
      }
      entry.more = more;
      show(id, entry);
      app.redraw();
      return null;
    },
    loaded: () =>
      new Promise((resolve) => {
        if (!diff.get().loading) {
          resolve();
          return;
        }
        const stop = diff.subscribe(() => {
          if (diff.get().loading) return;
          stop();
          resolve();
        });
      }),
    refresh: diff.refresh,
    close: () => {
      closed = true;
      stop();
      diff.close();
    },
  };
}
