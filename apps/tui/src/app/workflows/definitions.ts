/**
 * The files that define workflows, in the person's own editor. T3 has one call for its check and for saving: it loads the
 * code on the machine and writes the file only when nothing is wrong. Nothing here loads code but that call.
 */
import type {
  DefinitionFile,
  DefinitionProblem,
} from "../../client/areas/workflows/definitions.ts";
import { plainly } from "../../client/secrets.ts";
import type { Host, Result } from "../../client/types.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import { count } from "../format.ts";
import { editorName, editText } from "../files/editor.ts";
import { askToDrop } from "../files/edit.ts";
import { merge } from "../files/merge.ts";
import { textsNamed } from "../files/unsaved.ts";
import { mayNot } from "../rights.ts";
import type { App } from "../types.ts";
import { startOf } from "./example.ts";

const NAME = /^[A-Za-z0-9_][\w.-]*\.ts$/u;
const MOST_PROBLEMS = 6;
const RIGHT = "terminal:operate";

export const textsOf = (app: App, { environmentId }: Host) =>
  textsNamed(app, "Enter", (name) => `workflow:${JSON.stringify([environmentId, name])}`);

/** What was deleted stands apart, so that it never takes the place of an edit that waits. */
const deletedOf = (app: App, { environmentId }: Host) =>
  textsNamed(app, "^Z", (name) => `workflow-deleted:${JSON.stringify([environmentId, name])}`);

/** Saving runs code on the machine, so it takes the right for its shells. */
export const cannotSave = (app: App, { environmentId }: Host) => mayNot(app, environmentId, RIGHT);

export const problemWords = ({ line, message }: DefinitionProblem) =>
  `${line === null ? "" : `Line ${line}: `}${plainly(message)}`;
const lineOfMarks = (text: string) =>
  text.split("\n").findIndex((line) => line.startsWith("<<<<<<< ")) + 1;
const same = (one: string, other: string) =>
  one.replace(/\r\n/gu, "\n") === other.replace(/\r\n/gu, "\n");

export interface Definitions {
  readonly edit: (name: string) => Promise<void>;
  readonly create: () => void;
  readonly remove: (file: DefinitionFile) => void;
  /** Drops a text that is not saved yet, after a question. */
  readonly drop: (name: string) => void;
}

export function editDefinitions(app: App, host: Host, done: () => void): Definitions {
  const { client } = app;
  const { environmentId, label } = host;
  const unsaved = textsOf(app, host);
  const deleted = deletedOf(app, host);

  const read = async (name: string) => {
    const found = await app.busy(`Reading ${name}`, client.workflowDefinitions(environmentId));
    if (found.ok)
      return { ok: true as const, file: found.files.find((each) => each.name === name) };
    app.fail(found.message);
    return { ok: false as const };
  };
  const failed = (message: string): Result => ({ ok: false, message });

  const discard = (name: string) => {
    unsaved.drop(name);
    app.say("Your text was dropped.");
    done();
  };

  /** The old text comes back through the same check. */
  const undo = (name: string, old: string | null, now: string) => async (): Promise<Result> => {
    const found = await client.workflowDefinitions(environmentId);
    if (!found.ok) return found;
    const file = found.files.find((each) => each.name === name);
    if (file && !same(file.source, now))
      return failed(`${name} was changed again meanwhile, so it stays as it is.`);
    const back =
      old === null
        ? await client.removeWorkflowDefinition(environmentId, name)
        : await client.saveWorkflowDefinition(environmentId, name, old);
    done();
    if (!back.ok) return back;
    const [problem] = back.problems;
    return back.written
      ? { ok: true }
      : failed(problem ? problemWords(problem) : "T3 Code refused it.");
  };

  const refused = (
    name: string,
    base: string | null,
    text: string,
    problems: ReadonlyArray<DefinitionProblem>,
    say: string,
  ) => {
    const more = problems.length - MOST_PROBLEMS;
    app.open({
      kind: "choose",
      title: `${name} was not saved`,
      text: [
        ...problems.slice(0, MOST_PROBLEMS).map(problemWords),
        ...(more > 0 ? [`and ${count(more, "more problem")}`] : []),
        ...(problems.length === 0 ? [`T3 Code on ${label} refused it and named no reason.`] : []),
      ].join("\n"),
      answers: [
        { key: "n", label: "Later", run: () => app.say(`${say}.`) },
        {
          key: "1",
          label: "Back to the editor",
          run: () => void write(name, base, text, problems[0]?.line ?? 1),
        },
        { key: "2", label: "Drop my text", run: () => discard(name) },
      ],
    });
  };

  /** Somebody else wrote it meanwhile. What came from them is never loaded before it was shown. */
  const conflict = (
    name: string,
    base: string | null,
    mine: string,
    theirs: string | null,
    say: string,
  ) => {
    done();
    const later = { key: "n", label: "Decide later", run: () => app.say(`${say}.`) };
    if (theirs === null) {
      app.open({
        kind: "choose",
        title: `${name} is not there any more`,
        text: "It was removed while you edited it. Nothing was saved.",
        answers: [
          later,
          {
            key: "1",
            label: "Write it again with your text",
            run: () => void save(name, null, mine),
          },
          { key: "2", label: "Leave it as it is and drop your text", run: () => discard(name) },
        ],
      });
      return;
    }
    const both = merge(base ?? "", mine, theirs);
    const show = (title: string, text: string, take: (() => void) | null) =>
      app.open({
        kind: "text",
        title,
        status: "Nothing is saved yet",
        foot: () => (take ? "" : "Esc goes back to the choice."),
        ...(take
          ? {
              keys: [
                {
                  key: "y",
                  label: "check and save it",
                  run: () => {
                    app.closeSheets();
                    take();
                  },
                },
              ],
            }
          : { closed: () => conflict(name, base, mine, theirs, say) }),
        lines: (width) =>
          plainly(text)
            .split("\n")
            .flatMap((line) => paragraph(line, width)),
      });
    app.open({
      kind: "choose",
      title: `${name} was changed while you edited it`,
      text: "Nothing was saved. Which one stays?",
      answers: [
        later,
        {
          key: "1",
          label: "Yours",
          note: "their change is lost",
          run: () => void save(name, theirs, mine, false),
        },
        { key: "2", label: "Theirs", note: "your change is lost", run: () => discard(name) },
        {
          key: "3",
          label: "Both",
          note: both.marks
            ? "the same lines changed, so your editor opens with marks"
            : "shown before it is saved",
          run: () => {
            if (both.marks) void write(name, theirs, both.text, lineOfMarks(both.text), false);
            else {
              unsaved.keep(name, both.text, theirs);
              show(
                `${name} with both changes`,
                both.text,
                () => void save(name, theirs, both.text, false),
              );
            }
          },
        },
        { key: "4", label: "See theirs first", run: () => show(`${name}, theirs`, theirs, null) },
      ],
    });
  };

  const save = async (
    name: string,
    /** What it replaces, or null for a new file. */
    base: string | null,
    text: string,
    /** Not over a text of somebody else: taking that back would load it. */
    canUndo = true,
  ): Promise<void> => {
    const isHere = app.here();
    const say = unsaved.keep(name, text, base ?? "");
    const found = await read(name);
    if (!found.ok) {
      done();
      return;
    }
    const theirs = found.file?.source ?? null;
    if (theirs !== base) {
      const ask = () => conflict(name, base, text, theirs, say);
      if (isHere()) ask();
      else app.fail(`${name} was changed while you edited it. ${say}.`, ask, "decides");
      return;
    }
    const saved = await app.busy(
      `Checking ${name} on ${label}`,
      client.saveWorkflowDefinition(environmentId, name, text),
    );
    done();
    if (!saved.ok) {
      app.fail(`${saved.message} ${say}.`, () => void save(name, base, text, canUndo));
      return;
    }
    if (!saved.written) {
      refused(name, base, text, saved.problems, say);
      return;
    }
    unsaved.drop(name);
    if (canUndo) app.undo.push(undo(name, base, text));
    const back = canUndo ? " ^Z undoes" : "";
    const [problem] = saved.problems;
    if (problem) app.fail(`${name} is saved, but not in use yet. ${problemWords(problem)}${back}`);
    else app.say(`${name} is saved and in use.${back}`);
    done();
  };

  /** Out to the editor with `text`, and on with what comes back. */
  const write = async (
    name: string,
    base: string | null,
    text: string,
    line: number,
    canUndo = true,
  ): Promise<void> => {
    let kept: string | null = null;
    const next = await editText(
      app,
      { name, text, line, opened: unsaved.opened(name, base) },
      (left) => {
        kept = unsaved.keep(name, left, base ?? "");
      },
    );
    if (next === null)
      app.fail(
        kept === null
          ? `${editorName()} did not end well. Nothing was saved.`
          : `${editorName()} was ended before it was done. ${kept}.`,
      );
    else if (next === (base ?? startOf(name)) || next.trim() === "") {
      unsaved.drop(name);
      app.say(
        base === null ? "Nothing was written, so there is no new file." : "Nothing was changed.",
      );
    } else if (/^<<<<<<< yours$/mu.test(next)) {
      const say = unsaved.keep(name, next, base ?? "");
      app.fail(`There are still marks in the text, so nothing was saved. ${say}.`);
    } else {
      await save(name, base, next, canUndo);
      return;
    }
    done();
  };

  const edit = async (name: string) => {
    const isHere = app.here();
    const found = await read(name);
    if (!found.ok || !isHere(`${name} is not open, you had gone on. Enter opens it.`)) return;
    const mine = unsaved.look(name);
    const source = found.file?.source ?? null;
    const locked = cannotSave(app, host);
    if (locked !== null && source !== null)
      app.open({
        kind: "text",
        title: name,
        status: "To read only",
        foot: () => locked,
        keys: [{ key: "c", label: "copy", run: () => app.copy(source, name) }],
        lines: (width) =>
          plainly(source)
            .split("\n")
            .flatMap((text) => paragraph(text, width)),
      });
    else if (mine && mine.base !== (source ?? ""))
      conflict(name, mine.base, mine.text, source, unsaved.keep(name, mine.text, mine.base));
    else if (source === null && !mine) {
      app.fail(`${name} is not there any more.`);
      done();
    } else
      await write(
        name,
        source,
        mine?.text ?? source!,
        mine ? 1 : (found.file?.problems[0]?.line ?? 1),
      );
  };

  return {
    edit,
    drop: (name) => askToDrop(app, name, () => discard(name)),
    create: () => {
      const locked = cannotSave(app, host);
      if (locked !== null) {
        app.fail(locked);
        return;
      }
      app.open({
        kind: "ask",
        title: `Name of the file on ${label}`,
        about: "It begins with an example in your editor. Nothing is saved before you leave that.",
        placeholder: "release.ts",
        enter: "open the editor",
        run: (typed) => {
          const name = /\.ts$/u.test(typed.trim()) ? typed.trim() : `${typed.trim()}.ts`;
          if (!NAME.test(name))
            return "Letters, digits, dashes, underscores and dots, such as release.ts.";
          const isHere = app.here();
          void read(name).then((found) => {
            if (!found.ok || !isHere(`${name} is not begun, you had gone on. ^K “New workflow”.`))
              return;
            if (found.file) void edit(name);
            else
              void write(
                name,
                null,
                unsaved.look(name)?.text ?? deleted.look(name)?.text ?? startOf(name),
                1,
              );
          });
          return null;
        },
      });
    },
    remove: ({ name, source, workflows }) => {
      const locked = cannotSave(app, host);
      if (locked !== null) {
        app.fail(locked);
        return;
      }
      const names = workflows.map((each) => each.replace(/@\d+$/u, ""));
      app.open({
        kind: "choose",
        title: `Delete ${name} on ${label}?`,
        text: `${names.length === 0 ? "No workflow is in use from it." : `${names.length === 1 ? "The workflow" : "The workflows"} ${names.join(", ")} ${names.length === 1 ? "goes" : "go"} with it, and nothing starts ${names.length === 1 ? "it" : "them"} any more.`} Its text is kept, so ^Z brings it back.`,
        answers: [
          {
            key: "y",
            label: "Delete it",
            run: () => {
              deleted.look(name);
              deleted.keep(name, source, "");
              void app
                .busy(`Deleting ${name}`, client.removeWorkflowDefinition(environmentId, name))
                .then((removed) => {
                  if (removed.ok && removed.written) {
                    const bringBack = undo(name, source, source);
                    app.undo.push(async () => {
                      const back = await bringBack();
                      if (back.ok) deleted.drop(name);
                      return back;
                    });
                    app.say(`${name} is deleted. ^Z undoes`);
                  } else {
                    deleted.drop(name);
                    const [problem] = removed.ok ? removed.problems : [];
                    app.fail(
                      removed.ok
                        ? problem
                          ? problemWords(problem)
                          : "T3 Code refused it."
                        : removed.message,
                    );
                  }
                  done();
                });
            },
          },
          { key: "n", label: "Keep it", run: () => {} },
        ],
      });
    },
  };
}
