/** What can be done on the diff page, for the action table. */
import { count } from "../format.ts";
import { pickBranch } from "../git/branches.ts";
import { type Desk, fileAt, goToFile, indexAt } from "./desk.ts";
import { findMark, goTo, type Row, seek, TOP } from "./rows.ts";
import { pickSource } from "./sources.ts";

export interface Acts {
  readonly takeOut: () => void;
  readonly allFiles: () => void;
  readonly hunk: (by: 1 | -1) => void;
  readonly extend: (by: 1 | -1) => void;
  readonly wholeFile: () => void;
  readonly copyPath: () => void;
  readonly copyPatch: (all: boolean) => void;
  readonly sources: () => void;
  readonly pickFile: () => void;
  readonly refresh: () => void;
}

export function createActs(desk: Desk): Acts {
  const { app, ref, handle, repository, files, place, set, rows, height } = desk;
  return {
    takeOut: () => {
      const file = fileAt(desk);
      if (!file) return;
      if (!desk.out.delete(file.path)) desk.out.add(file.path);
      app.redraw();
    },
    allFiles: () => {
      const list = files().list();
      const now = fileAt(desk);
      files().setAll(list.some((file) => !files().isOpen(file.id)));
      if (now) goToFile(desk, now.id);
    },
    hunk: (by) => {
      const isHunk = (row: Row) =>
        row.item !== null &&
        row.comment === null &&
        files().item(row.file, row.item)?.kind === "hunk";
      const next = seek(rows(), indexAt(desk), by, isHunk);
      if (next >= 0) set(goTo(place(), rows(), height(), next, "top"));
    },
    extend: (by) => {
      const { mark, from } = place();
      if (mark?.item == null) return;
      const kindOf = (index: number) => files().item(mark.file, index)?.kind;
      const next = mark.item + by;
      const kind = kindOf(next);
      // A comment is about lines that stand together.
      if (kind === undefined || kind === "hunk" || kind === "note") return;
      const row = findMark(rows(), { ...mark, item: next, comment: null });
      if (row >= 0) set({ ...goTo(place(), rows(), height(), row), from: from ?? mark.item });
    },
    wholeFile: () => {
      const file = fileAt(desk);
      if (!file) return;
      files().setOpen(file.id, true);
      void files()
        .expand(file.id, "all")
        .then((problem) => problem !== null && app.fail(problem));
    },
    copyPath: () => {
      const file = fileAt(desk);
      if (file) app.copy(file.path, "Path");
    },
    copyPatch: (all) => {
      const list = all ? files().list() : [fileAt(desk)].filter((file) => file !== null);
      const read = Promise.all(list.map((file) => files().patch(file.id)));
      void app.busy("Reading the patch", read).then((texts) => {
        if (texts.some((text) => text === null)) app.fail("A part of the patch could not be read.");
        else app.copy(texts.join(""), all ? `Patch of ${count(list.length, "file")}` : "Patch");
      });
    },
    sources: () =>
      pickSource(app, {
        now: desk.source(),
        thread: handle.get,
        commits: desk.commits,
        withoutCommits: desk.withoutCommits,
        uncommitted: () => (repository.state().loading ? null : repository.state().files.length),
        repositories: () => {
          const names = new Set(
            files()
              .state()
              .files.map((file) => file.repository ?? ""),
          );
          return names.size > 1 ? [...names] : [];
        },
        repository: desk.only(),
        isRepository: desk.folder !== undefined || repository.state().repository,
        folder: desk.folder,
        others: desk.others(),
        choose: desk.show,
        chooseRepository: (name) => {
          desk.setOnly(name);
          set(TOP);
        },
        chooseBranch: (other) =>
          pickBranch(app, other === undefined ? ref : { ...ref, repository: other }, {
            title: "Compare with",
            enter: "compare",
            current: other === desk.folder ? repository.state().branch : null,
            choose: (base) =>
              desk.show({
                kind: "branch",
                base,
                ...(other !== undefined && { repository: other }),
              }),
          }),
      }),
    pickFile: () =>
      app.open({
        kind: "pick",
        title: "Go to a file",
        placeholder: "Type a part of its path",
        enter: "go",
        long: true,
        empty: "No changed file has this in its path.",
        rows: (query) => {
          const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
          return files()
            .list()
            .filter(({ path }) => words.every((word) => path.toLowerCase().includes(word)))
            .map((file) => ({
              key: file.id,
              title: file.path,
              right: `+${file.additions} −${file.deletions}`,
              run: () => {
                files().setOpen(file.id, true);
                goToFile(desk, file.id);
              },
            }));
        },
      }),
    refresh: () => {
      files().refresh();
      void repository.git.refresh();
      desk.loadCommits();
    },
  };
}
