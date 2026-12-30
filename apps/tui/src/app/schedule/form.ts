/** One scheduled task as a form. A new one is kept until it is made; one that is there changes with every answer. */
import type { TaskInput, TaskThread } from "../../client/areas/schedule/types.ts";
import type { ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { Branch } from "../../client/areas/projects/types.ts";
import type { Host, ModelChoice, Project } from "../../client/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { padded } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { notWider } from "../new-thread/kept.ts";
import { copyKey, masked } from "../masked.ts";
import { workspaceValues, workspaceWords } from "../new-thread/workspaces.ts";
import {
  choiceFor,
  fullName,
  modelGroups,
  PERMISSION_NOTES,
  PERMISSIONS,
} from "../options/groups.ts";
import type { App, OptionGroup, PickRow } from "../types.ts";
import { tasksOf } from "./known.ts";
import { callersOf, setSignature } from "./webhook.ts";
import { readSchedule, WHEN_HELP } from "./when.ts";
import { whenOf } from "./words.ts";
import { zoneOf } from "../zone.ts";

/** What is not chosen yet is what a new thread would get. */
interface Draft extends Omit<TaskInput, "model" | "runtimeMode" | "projectId"> {
  readonly project: Project;
  readonly model: TaskInput["model"] | null;
  readonly runtimeMode: TaskInput["runtimeMode"] | null;
  readonly when: string;
}

const drafts = new WeakMap<App, Map<Host["environmentId"], Draft>>();

const THREADS: ReadonlyArray<readonly [TaskThread["kind"], string, string]> = [
  ["new", "a new one each time", "every run stands alone in the list"],
  ["continue", "one, that goes on", "each run knows what the others said"],
  ["fresh", "one, begun anew", "one thread, but no run knows the others"],
];
const threadWords = (kind: TaskThread["kind"]) => THREADS.find(([each]) => each === kind)![1];
const oneLine = (text: string) => text.trim().split("\n")[0] ?? "";

function pick(
  app: App,
  title: string,
  placeholder: string,
  values: () => OptionGroup["values"],
  empty: () => string,
): void {
  app.open({
    kind: "pick",
    title,
    placeholder,
    emptyFor: empty,
    rows: (query) => {
      const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
      return values()
        .filter(({ label, note, terms }) =>
          words.every((word) =>
            `${label} ${note ?? ""} ${terms ?? ""}`.toLowerCase().includes(word),
          ),
        )
        .map(({ key, label, note, on, disabled, set }) => ({
          key,
          before: [{ text: padded(on ? SYMBOLS.done : "", 2), style: { bold: true } }],
          title: label,
          bold: on,
          note,
          disabled,
          run: set,
        }));
    },
  });
}

export function openTask(
  app: App,
  host: Host,
  /** One that is there, or a new one in this project. */
  what: { readonly id: ScheduledTaskId } | { readonly start: Project | null },
  made: (id: ScheduledTaskId) => void = () => {},
): void {
  const { environmentId } = host;
  const id = "id" in what ? what.id : null;
  const tasks = tasksOf(app, environmentId);
  const projects = () =>
    app
      .overview()
      .projects.filter((each) => each.environmentId === environmentId && !each.archived);
  const mine = drafts.get(app) ?? new Map<Host["environmentId"], Draft>();
  drafts.set(app, mine);

  const begin = (): Draft | null => {
    const start = "start" in what ? what.start : null;
    const project =
      (start?.environmentId === environmentId ? start : null) ??
      projects().find((each) => !each.scratch) ??
      projects()[0];
    if (!project) return null;
    return {
      project,
      title: "",
      prompt: "",
      schedule: { type: "fixed_time", timeOfDay: "09:00" },
      when: "Every day at 09:00",
      thread: { kind: "new" },
      steers: false,
      workspace: { kind: "project" },
      model: null,
      runtimeMode: null,
      gate: null,
    };
  };
  const current = (): Draft | null => {
    if (id === null) return mine.get(environmentId) ?? null;
    const task = tasks.get().tasks.find((each) => each.id === id);
    const project = projects().find((each) => each.id === task?.projectId);
    return task && project
      ? { ...task, when: whenOf(task, zoneOf(tasks.get().timeZone, app.clock.now())), project }
      : null;
  };
  if (id === null && !mine.has(environmentId)) {
    const draft = begin();
    if (!draft) {
      app.fail(`${host.label} has no project yet. ^K “Add project” makes one.`);
      return;
    }
    mine.set(environmentId, draft);
  }

  let models: { readonly get: () => ReadonlyArray<ModelChoice> } = { get: () => [] };
  let defaults: { readonly get: () => { readonly runtimeMode: TaskInput["runtimeMode"] } | null } =
    { get: () => null };
  let branches: ReadonlyArray<Branch> = [];
  let branchWords = "Loading";
  let stop = () => {};
  /** Models, usual permissions and branches are those of the project. */
  const ask = (project: Project) => {
    stop();
    const some = app.client.modelsFor(environmentId, project.id);
    const usual = app.client.newThreadDefaults(environmentId, project.id);
    const redraw = () => app.redraw("data");
    const stops = [some.subscribe(redraw), usual.subscribe(redraw)];
    models = some;
    defaults = usual;
    branches = [];
    branchWords = "Loading";
    let over = false;
    void app.client.branches(environmentId, project.id).then((found) => {
      if (over) return;
      if (found.ok) branches = found.branches;
      branchWords = found.ok ? "Nothing matches." : found.message;
      redraw();
    });
    stop = () => {
      over = true;
      for (const each of stops) each();
    };
  };
  const first = current();
  if (first) ask(first.project);

  /** For what was typed: comes back with why it was refused, so that the line stays with it. */
  const put = ({ when, project, ...patch }: Partial<Draft>): Promise<string | null> | null => {
    const now = current();
    if (id === null) {
      if (now)
        mine.set(environmentId, {
          ...now,
          ...patch,
          ...(when !== undefined && { when }),
          ...(project && { project }),
        });
      app.redraw();
      return null;
    }
    const { model, runtimeMode, ...rest } = patch;
    return app.enter(() =>
      tasks.change(id, { ...rest, ...(model && { model }), ...(runtimeMode && { runtimeMode }) }),
    );
  };
  const change = (patch: Partial<Draft>) =>
    void put(patch)?.then((refused) => {
      if (refused !== null) app.fail(refused, () => change(patch));
    });
  const choice = (draft: Draft) => choiceFor(models.get(), draft.model);
  const modeOf = (draft: Draft) => {
    const wanted = draft.runtimeMode ?? defaults.get()?.runtimeMode ?? null;
    return wanted === null ? null : notWider(wanted, choice(draft));
  };

  const askText = (
    title: string,
    text: string,
    use: (text: string) => ReturnType<typeof put>,
    more: {
      readonly about?: string;
      readonly multiline?: boolean;
      readonly needed?: string;
      readonly placeholder: string;
    },
  ) =>
    app.open({
      kind: "ask",
      title,
      text,
      placeholder: more.placeholder,
      enter: "keep",
      ...(more.about !== undefined && { about: more.about }),
      ...(more.multiline === true && { multiline: true }),
      run: (typed) => {
        if (typed.trim() === "" && more.needed !== undefined) return more.needed;
        return use(typed.trim());
      },
    });

  const askWhen = (draft: Draft) => {
    const zone = zoneOf(tasks.get().timeZone, app.clock.now());
    app.open({
      kind: "ask",
      title: "When it runs",
      about: `${WHEN_HELP}${zone.other === null ? "" : ` Times are those of ${host.label}, ${zone.other}.`}`,
      text: draft.when,
      placeholder: "daily 09:00",
      enter: "keep",
      run: (typed) => {
        if (typed.trim() === draft.when) return null;
        const read = readSchedule(typed, app.clock.now(), zone);
        if (!read.ok) return read.message;
        if (id !== null && draft.schedule.type === "webhook")
          // Its filters, its rule for duplicates and its age limit belong to the address, and so do those who call it.
          return read.schedule.type === "webhook"
            ? null
            : "Make a new task for a time. This one would lose its rules.";
        return put({ schedule: read.schedule, when: typed.trim() });
      },
    });
  };
  const askThread = (draft: Draft) =>
    app.open({
      kind: "choose",
      title: "Thread of its runs",
      answers: THREADS.map(([kind, label, note], index) => ({
        key: String(index + 1),
        label: `${label}${kind === draft.thread.kind ? `  ${SYMBOLS.done}` : ""}`,
        note,
        run: () => {
          const { thread } = draft;
          const ref = "ref" in thread ? thread.ref : null;
          change({
            thread: kind === "new" ? { kind } : { kind, ref },
            ...(kind !== "continue" && { steers: false }),
          });
        },
      })),
    });
  const askPermissions = (draft: Draft) => {
    const now = modeOf(draft);
    app.open({
      kind: "choose",
      title: "Permissions",
      text: "Nobody may be there to answer when it runs.",
      answers: (choice(draft)?.runtimeModes ?? []).map((mode, index) => ({
        key: String(index + 1),
        label: `${PERMISSIONS[mode]}${mode === now ? `  ${SYMBOLS.done}` : ""}`,
        note: PERMISSION_NOTES[mode],
        run: () => change({ runtimeMode: mode }),
      })),
    });
  };

  const create = (draft: Draft) => {
    const model = choice(draft)?.selection;
    const runtimeMode = modeOf(draft);
    if (draft.title.trim() === "") app.fail("It needs a title.");
    else if (draft.prompt.trim() === "") app.fail("It needs a prompt.");
    else if (!model || runtimeMode === null)
      app.fail("The models of this machine are not known yet. Choose one, or try again.");
    else {
      const { project, when: _, ...rest } = draft;
      const isHere = app.here();
      void app
        .busy(
          "Creating the task",
          tasks.create({ ...rest, projectId: project.id, model, runtimeMode }),
        )
        .then((result) => {
          if (!result.ok) {
            app.fail(result.message);
            return;
          }
          mine.delete(environmentId);
          if (isHere()) {
            app.closeSheets();
            made(result.id);
          }
          app.say(`${draft.title} is set up.`);
        });
    }
  };

  const rows = (draft: Draft): ReadonlyArray<PickRow> => {
    const task = tasks.get().tasks.find((each) => each.id === id);
    const model = choice(draft);
    const mode = modeOf(draft);
    const [place, from] = workspaceWords(draft.workspace, branches);
    return [
      {
        ...formRow("project", "Project", draft.project.title),
        disabled: id === null ? null : "stays",
        run: () =>
          pick(
            app,
            "Project of the task",
            "Type to filter",
            () =>
              projects().map((project) => ({
                key: project.id,
                label: project.title,
                note: project.path,
                on: project.id === draft.project.id,
                set: () => {
                  ask(project);
                  change({
                    project,
                    workspace: { kind: "project" },
                    model: null,
                    runtimeMode: null,
                  });
                },
              })),
            () => "No project is called that.",
          ),
      },
      {
        ...formRow("title", "Title", draft.title || "not written yet"),
        run: () =>
          askText("Title", draft.title, (title) => put({ title }), {
            placeholder: "What it is for",
            needed: "It needs a title.",
          }),
      },
      {
        ...formRow("prompt", "Prompt", oneLine(draft.prompt) || "not written yet"),
        run: () =>
          askText("Prompt", draft.prompt, (prompt) => put({ prompt }), {
            placeholder: "What the agent should do",
            multiline: true,
            needed: "It needs a prompt.",
            ...(draft.schedule.type === "webhook" && {
              about:
                "{{body}} is what was sent, {{body.name}} a part of it, {{headers.name}} a header.",
            }),
          }),
      },
      { ...formRow("when", "When", draft.when), run: () => askWhen(draft) },
      {
        ...formRow("thread", "Thread", threadWords(draft.thread.kind)),
        run: () => askThread(draft),
      },
      ...(draft.thread.kind === "continue"
        ? [
            {
              ...formRow(
                "steers",
                "If it works",
                draft.steers ? "joins the turn" : "waits for the end of the turn",
              ),
              run: () => change({ steers: !draft.steers }),
            },
          ]
        : []),
      {
        ...formRow("workspace", "Workspace", place, from),
        run: () =>
          pick(
            app,
            "Where it works",
            "Type to filter: a branch, worktree",
            () => workspaceValues(branches, draft.workspace, (workspace) => change({ workspace })),
            () => branchWords,
          ),
      },
      {
        ...formRow("model", "Model", model ? fullName(model) : "not known yet"),
        run: () =>
          pick(
            app,
            "Model",
            "Type to filter models",
            () =>
              modelGroups({
                models: models.get(),
                selection: draft.model,
                setModel: (selection) => change({ model: selection }),
              })[0]!.values,
            () => (models.get().length === 0 ? "Loading" : "No model is called that."),
          ),
      },
      {
        ...formRow(
          "permissions",
          "Permissions",
          mode === null ? "not known yet" : PERMISSIONS[mode],
        ),
        disabled: model ? null : "not known yet",
        run: () => askPermissions(draft),
      },
      {
        ...formRow(
          "gate",
          "Only if",
          draft.gate ?? "always",
          draft.gate === null ? "" : "ends with 0",
        ),
        run: () =>
          askText("Only if", draft.gate ?? "", (gate) => put({ gate: gate || null }), {
            placeholder: 'A command, such as: test -n "$(git status --porcelain)"',
            about:
              "Runs before each run, in the project. The agent only starts when it ends with 0. Empty: always.",
          }),
      },
      ...(task?.webhook
        ? [
            {
              ...formRow(
                "address",
                "Address",
                masked(task.webhook.address),
                "Enter copies all of it",
              ),
              enter: "copy",
              run: () => copyKey(app, task.webhook!.address),
            },
            {
              ...formRow("callers", "Started by", callersOf(task)),
              run: () => setSignature(app, { host, task }),
            },
          ]
        : []),
      ...(id === null
        ? [{ ...formAction("create", "Create task"), run: () => create(draft) }]
        : []),
    ];
  };

  app.open({
    kind: "form",
    title: id === null ? `New scheduled task on ${host.label}` : (first?.title ?? "Scheduled task"),
    rows: () => {
      const draft = current();
      return draft ? rows(draft) : [];
    },
    closed: () => stop(),
  });
}
