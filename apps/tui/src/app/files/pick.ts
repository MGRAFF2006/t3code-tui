/** `^P`: a pick over the files of the thread's folder. Changed files first, folders open while typing, Tab looks inside. */
import type { FolderEntry, TextMatch } from "../../client/areas/files/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { bold, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { openRepository } from "../git/repository.ts";
import { mayNot } from "../rights.ts";
import type { App, PickRow, PickSheet } from "../types.ts";
import { createEditing } from "./edit.ts";
import { filesRead } from "./known.ts";
import { openFile, placeIn } from "./open.ts";
import { folderOf as workOf, unsavedFiles } from "./unsaved.ts";

const LOOK_AFTER_MS = 40;
const SEARCH_AFTER_MS = 150;
const LEAST_LETTERS = 2;
const FEW_CHANGED = 12;

/** How the words of a search in files are meant. */
type How = "plain" | "word" | "pattern";
const HOW: Readonly<Record<How, readonly [next: How, words: string, change: string]>> = {
  plain: ["word", "", "whole words"],
  word: ["pattern", ", whole words", "as a pattern"],
  pattern: ["plain", ", as a pattern", "plain"],
};

type Mode = "names" | "text";

/** A question to the machine whose answer comes later. Only the newest one counts. */
interface Asked<A> {
  readonly query: string;
  readonly answer: A | null;
  readonly problem: string | null;
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const hasWords = (query: string) => {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return (text: string) => words.every((word) => text.toLowerCase().includes(word));
};

/** Whether the letters come in this order, as when somebody writes `tmr` for `timer.ts`. */
const hasLetters = (query: string) => (text: string) => {
  let at = 0;
  for (const letter of query.toLowerCase().replace(/\s/gu, "")) {
    at = text.toLowerCase().indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
};

export function openFiles(app: App, ref: ThreadRef, start: { text?: string; mode?: Mode } = {}) {
  const { client, clock } = app;
  const repository = openRepository(app, ref);
  const folders = new Map<string, ReadonlyArray<FolderEntry> | "asked" | "none">();
  let named: Asked<{ readonly entries: ReadonlyArray<FolderEntry>; readonly truncated: boolean }> =
    {
      query: "",
      answer: null,
      problem: null,
    };
  let inside: Asked<{
    readonly matches: ReadonlyArray<TextMatch>;
    readonly truncated: boolean;
    readonly note: string | null;
  }> = {
    query: "",
    answer: null,
    problem: null,
  };
  let mode: Mode = start.mode ?? "names";
  let query = start.text ?? "";
  let how: How = "plain";
  let showIgnored = false;
  let isOpen = false;
  let shown = 0;
  let stopWaiting = () => {};
  const redraw = () => isOpen && app.redraw("data");
  const stopRepository = repository.subscribe(redraw);

  const branch = () => repository.state().branch;
  const project = app.rowOf(ref)?.projectTitle ?? "";

  const listFolder = (path: string) => {
    if (folders.has(path)) return;
    folders.set(path, "asked");
    void client.listFolder(ref, path).then((listed) => {
      folders.set(path, listed.ok ? listed.entries : "none");
      if (!listed.ok && path === "") named = { ...named, problem: listed.message };
      redraw();
    });
  };
  const askNames = (wanted: string) => {
    if (named.query === wanted) return;
    named = { ...named, query: wanted, problem: null };
    stopWaiting();
    if (wanted.trim() === "") return;
    stopWaiting = clock.later(LOOK_AFTER_MS, () => {
      void client.findFiles(ref, wanted).then((found) => {
        if (named.query !== wanted) return;
        named = found.ok
          ? { query: wanted, answer: { ...found, entries: found.entries }, problem: null }
          : { ...named, problem: found.message };
        answered = wanted;
        redraw();
      });
    });
  };
  /** The words the list of names answers. While the next answer is on its way only what fits both is shown. */
  let answered = "";
  const askInside = (wanted: string) => {
    if (inside.query === wanted) return;
    inside = { query: wanted, answer: null, problem: null };
    stopWaiting();
    if (wanted.trim().length < LEAST_LETTERS) return;
    stopWaiting = clock.later(SEARCH_AFTER_MS, () => {
      void client
        .searchText(ref, {
          query: wanted,
          caseSensitive: wanted !== wanted.toLowerCase(),
          wholeWord: how === "word",
          regex: how === "pattern",
        })
        .then((found) => {
          if (inside.query !== wanted) return;
          inside = found.ok
            ? { query: wanted, answer: found, problem: null }
            : { query: wanted, answer: null, problem: found.message };
          redraw();
        });
    });
  };

  const show = (text: string) => {
    query = text;
    app.closeSheets();
    isOpen = true;
    app.open(sheet());
  };
  /** Edits that have not reached their files. */
  const waiting = new Map(
    unsavedFiles(app)
      .filter(({ folder }) => folder === workOf(app, ref))
      .map((file) => [file.path, file]),
  );
  const editing = createEditing(app, ref, (path) => void openFile(app, ref, { path, line: null }));

  const fileRow = (path: string, line: number | null = null): PickRow => {
    const isChanged = repository.state().files.some((file) => file.path === path);
    return {
      key: `file:${path}`,
      title: path,
      path: true,
      bold: isChanged,
      ...(isChanged && { icon: icon("changed"), right: "changed" }),
      ...(waiting.has(path) && { right: "your edit is not saved" }),
      run: () => void openFile(app, ref, { path, line }),
    };
  };
  const folderRow = (path: string, ignored = false): PickRow => ({
    key: `folder:${path}`,
    title: `${path}/`,
    path: true,
    right: ignored ? "folder, ignored" : "folder",
    run: () => show(`${path}/`),
  });
  const entryRow = ({ path, kind, ignored }: FolderEntry, line: number | null): PickRow =>
    kind === "folder"
      ? folderRow(path, ignored)
      : { ...fileRow(path, line), ...(ignored && { right: "ignored" }) };

  const nameRows = (typed: string): ReadonlyArray<PickRow> => {
    const wanted = typed.trimStart();
    // What a program printed can be pasted as it is.
    const { path, line } = placeIn(wanted);
    const folder = folderOf(path);
    const isElsewhere = path.startsWith("/") || path.startsWith("~/");
    if (!isElsewhere) {
      listFolder(folder.slice(0, -1));
      askNames(path);
    }
    const rows = new Map<string, PickRow>();
    const add = (row: PickRow) => rows.has(row.key) || rows.set(row.key, row);
    const fits = hasWords(path);
    // A folder that is new as a whole is one entry of Git, and no file.
    const changed = repository.state().files.filter((file) => !file.path.endsWith("/"));
    const listed = folders.get(folder.slice(0, -1));
    const entries = Array.isArray(listed) ? (listed as ReadonlyArray<FolderEntry>) : [];
    const ignored = entries.filter((entry) => entry.ignored);
    const rest = path.slice(folder.length).toLowerCase();
    const here = entries.filter(
      (entry) => (!entry.ignored || showIgnored) && entry.name.toLowerCase().includes(rest),
    );
    if (isElsewhere) {
      if (!path.endsWith("/")) add({ ...fileRow(path, line), right: "outside of this folder" });
      return [...rows.values()];
    }
    if (path === "") {
      for (const file of waiting.values()) if (!file.isNew) add(fileRow(file.path));
      for (const file of changed.slice(0, FEW_CHANGED)) add(fileRow(file.path));
      for (const file of filesRead(ref)) add({ right: "read", ...fileRow(file) });
    } else for (const file of changed) if (fits(file.path)) add(fileRow(file.path, line));
    if (folder !== "" || path === "") for (const entry of here) add(entryRow(entry, line));
    if (path !== "")
      for (const entry of named.answer?.entries ?? [])
        if (`${entry.path}/` !== folder && (answered === path || fits(entry.path)))
          add(entryRow(entry, line));
    if (path !== "" && folder === "") for (const entry of here) add(entryRow(entry, line));
    if (ignored.length > 0 && (folder !== "" || path === ""))
      add({
        key: "ignored",
        title: showIgnored ? "Hide what Git ignores" : `Show ${ignored.length} that Git ignores`,
        keep: true,
        run: () => {
          showIgnored = !showIgnored;
          redraw();
        },
      });
    const all = [...rows.values()];
    if (answered !== path || path === "" || path.endsWith("/")) return all;
    if (all.some((row) => row.title === path)) return all;
    const fresh: PickRow = {
      key: "new",
      title: `New file ${path}`,
      right: "opens your editor",
      disabled: mayNot(app, ref.environmentId, "filesystem:write"),
      run: () => void editing.create(path),
    };
    // A whole name that nothing has is meant as one, however much something else resembles it.
    const isNear = /\.\w+$/u.test(path) ? fits : hasLetters(path);
    const isMeant = !all.some((row) => isNear(row.title));
    return isMeant ? [fresh, ...all] : [...all, fresh];
  };

  const matchRows = (typed: string): ReadonlyArray<PickRow> => {
    askInside(typed);
    return (inside.answer?.matches ?? []).map(({ path, line, text }, index) => ({
      key: `${path}:${line}:${index}`,
      title: text.trim().slice(0, 300) || " ",
      note: folderOf(path).slice(0, -1),
      right: `${path.slice(folderOf(path).length)}:${line}`,
      run: () => void openFile(app, ref, { path, line, find: typed }),
    }));
  };

  const empty = () => {
    if (mode === "names") {
      if (named.problem !== null) return named.problem;
      return answered === named.query && folders.get("") !== "asked"
        ? "No file is called that."
        : "Looking";
    }
    if (inside.problem !== null) return inside.problem;
    if (query.trim().length < LEAST_LETTERS) return "Two letters are enough to begin.";
    return inside.answer === null ? "Looking" : "That is in no file.";
  };

  const sheet = (): PickSheet => ({
    kind: "pick",
    long: true,
    get title() {
      const cut =
        mode === "names" ? named.answer?.truncated && answered !== "" : inside.answer?.truncated;
      const note = mode === "text" ? (inside.answer?.note ?? null) : null;
      const where = [project, branch()].filter(Boolean).join(", ");
      return [
        bold(mode === "names" ? "Files" : "Search in files"),
        quiet(
          `  ${where}${mode === "text" ? HOW[how][1] : ""}${note === null ? "" : `, not a pattern: ${note}`}${cut ? ", only the first ones" : ""}`,
        ),
      ];
    },
    placeholder: mode === "names" ? "Name, folder/ or path:line" : "Text in the files",
    text: query,
    enter: "open",
    hints: [
      {
        keys: "Tab",
        label: mode === "names" ? "search inside files" : "find by name",
        run: () => {
          mode = mode === "names" ? "text" : "names";
          show(query);
        },
      },
      ...(mode === "names"
        ? []
        : [
            {
              keys: "Shift+Tab",
              label: HOW[how][2],
              run: () => {
                [how] = HOW[how];
                inside = { query: "", answer: null, problem: null };
                show(query);
              },
            },
          ]),
    ],
    get empty() {
      return empty();
    },
    waits: (typed) =>
      mode === "names"
        ? named.problem === null && answered.trim() !== typed
        : inside.problem === null && inside.answer === null && typed.length >= LEAST_LETTERS,
    // How many there are in all only the machine knows, and it is not asked for that.
    total: () => shown,
    rows: (typed) => {
      query = typed;
      const rows = mode === "names" ? nameRows(typed) : matchRows(typed);
      shown = rows.length;
      return rows;
    },
    closed: () => {
      isOpen = false;
      // Going into a folder or to the other search closes one sheet and opens the next.
      queueMicrotask(() => {
        if (isOpen) return;
        stopWaiting();
        stopRepository();
        repository.close();
      });
    },
  });
  isOpen = true;
  app.open(sheet());
}
