/** One scheduled task as a form. A new one is kept until it is made; one that is there changes with every answer. */
import type { TaskInput, TaskThread } from "../../client/areas/schedule/types.ts";
import type { ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { Branch } from "../../client/areas/projects/types.ts";
import type { Host, ModelChoice, Project } from "../../client/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { padded } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { halfForm, startOver } from "../half-written.ts";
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
import { refused } from "../rights.ts";
import type { App, OptionGroup, PickRow } from "../types.ts";
import { tasksOf } from "./known.ts";
import {
  ageWords,
  FILTER_HELP,
  filterWords,
  MOST_FILTERS,
  problemWithKey,
  readAge,
  readFilter,
  readWindow,
  USUAL_WINDOW,
} from "./filters.ts";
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

/** The project by its id: what else T3 knows of it is asked again. */
type KeptDraft = Omit<Draft, "project"> & { readonly projectId: Project["id"] };
const keptDraft = ({ project, ...rest }: Draft): KeptDraft => ({ ...rest, projectId: project.id });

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
          on: on,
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
  if (refused(app, environmentId, "orchestration:operate")) return;
  const id = "id" in what ? what.id : null;
  const tasks = tasksOf(app, environmentId);
  const projects = () =>
    app
      .overview()
      .projects.filter((each) => each.environmentId === environmentId && !each.archived);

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
  const first = id === null ? begin() : null;
  /** One that is there changes at once, so only a new one can be left half-written. */
  const half = first && halfForm(app, `task:${environmentId}`, keptDraft(first));
  const current = (): Draft | null => {
    if (id === null) {
      if (!half) return null;
      const { projectId, ...rest } = half.get();
      const project = projects().find((each) => each.id === projectId) ?? begin()?.project;
      return project ? { ...rest, project } : null;
    }
    const task = tasks.get().tasks.find((each) => each.id === id);
    const project = projects().find((each) => each.id === task?.projectId);
    return task && project
      ? { ...task, when: whenOf(task, zoneOf(tasks.get().timeZone, app.clock.now())), project }
      : null;
  };
  if (id === null && !half) {
    app.fail(`${host.label} has no project yet. ^K “Add project” makes one.`);
    return;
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
  const shown = current();
  if (shown) ask(shown.project);

  /** For what was typed: comes back with why it was refused, so that the line stays with it. */
  const put = ({ when, project, ...patch }: Partial<Draft>): Promise<string | null> | null => {
    if (id === null) {
      half?.set({
        ...patch,
        ...(when !== undefined && { when }),
        ...(project && { projectId: project.id }),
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
  /** Which requests count. Every filter is a row of its own, and an empty one goes. */
  const requestRows = ({ schedule }: Draft): ReadonlyArray<PickRow> => {
    if (schedule.type !== "webhook") return [];
    const filters = schedule.filters ?? [];
    const { dedupe = {}, maxDeliveryAgeMinutes: oldest = null } = schedule;
    const { replayKey, coalesceKey, coalesceWindowSeconds: gathered = USUAL_WINDOW } = dedupe;
    /** Left out it would stay as it is, so what is empty is sent without the key. */
    const askKey = (
      field: "replayKey" | "coalesceKey",
      title: string,
      about: string,
      hint: string,
    ) =>
      app.open({
        kind: "ask",
        title,
        about,
        text: dedupe[field] ?? "",
        placeholder: hint,
        enter: "keep",
        run: (typed) => {
          const key = typed.trim();
          const problem = key === "" ? null : problemWithKey(key);
          if (problem !== null) return problem;
          const { [field]: _, ...others } = dedupe;
          return put({
            schedule: { ...schedule, dedupe: { ...others, ...(key !== "" && { [field]: key }) } },
          });
        },
      });
    const askFilter = (index: number) => {
      const before = filters[index];
      const text = before ? filterWords(before) : "";
      app.open({
        kind: "ask",
        title: before ? "Filter" : "New filter",
        about: `${FILTER_HELP}${before ? " Empty: remove it." : ""}`,
        text,
        placeholder: "body.action = opened",
        enter: "keep",
        run: (typed) => {
          if (typed.trim() === text.trim()) return null;
          if (typed.trim() === "")
            return put({ schedule: { ...schedule, filters: filters.toSpliced(index, 1) } });
          const read = readFilter(typed);
          if (!read.ok) return read.why;
          return put({
            schedule: { ...schedule, filters: filters.toSpliced(index, 1, read.filter) },
          });
        },
      });
    };
    return [
      ...filters.map((filter, index) => ({
        ...formRow(
          `filter:${index}`,
          index === 0 ? "Only requests" : "and",
          `${filter.op === "exists" ? "where " : "with "}${filterWords(filter)}`,
        ),
        run: () => askFilter(index),
      })),
      ...(filters.length < MOST_FILTERS
        ? [
            {
              ...formRow(
                "filter:new",
                filters.length === 0 ? "Only requests" : "",
                filters.length === 0 ? "all of them" : "add a filter",
                filters.length === 0 ? "Enter adds a filter" : undefined,
              ),
              run: () => askFilter(filters.length),
            },
          ]
        : []),
      {
        ...formRow(
          "duplicates",
          "Duplicate key",
          replayKey ?? "none",
          replayKey === undefined
            ? "the same request can run twice"
            : "the same one runs once in 7 days",
        ),
        run: () =>
          askKey(
            "replayKey",
            "Duplicate request key",
            "Requests with the same key run only once within 7 days. GitHub sends {{headers.x-github-delivery}}. Empty: none.",
            "{{headers.x-github-delivery}}",
          ),
      },
      {
        ...formRow(
          "coalesce",
          "Coalesce key",
          coalesceKey ?? "none",
          coalesceKey === undefined ? "every request runs" : "only the last one of them runs",
        ),
        run: () =>
          askKey(
            "coalesceKey",
            "Coalesce key",
            "Requests with the same key are gathered for a while, and only the last one runs. {{body.id}} gathers them by what they are about. Empty: none.",
            "{{body.id}}",
          ),
      },
      ...(coalesceKey === undefined
        ? []
        : [
            {
              ...formRow("window", "Gathered for", `${gathered} seconds`, "from the first one on"),
              run: () =>
                app.open({
                  kind: "ask" as const,
                  title: "How long they are gathered",
                  about: `From the first request on. Usually ${USUAL_WINDOW} seconds.`,
                  text: String(gathered),
                  placeholder: "10 to 3600 seconds",
                  enter: "keep",
                  run: (typed: string) => {
                    const seconds = typed.trim() === "" ? USUAL_WINDOW : readWindow(typed);
                    if (seconds === null) return "Write seconds from 10 to 3600.";
                    return put({
                      schedule: {
                        ...schedule,
                        dedupe: { ...dedupe, coalesceWindowSeconds: seconds },
                      },
                    });
                  },
                }),
            },
          ]),
      {
        ...formRow(
          "oldest",
          "Old requests",
          oldest === null ? "run too" : `skipped after ${ageWords(oldest)}`,
        ),
        run: () =>
          app.open({
            kind: "ask",
            title: "Skip requests older than",
            about:
              "While the machine is away, T3 Connect can hold a request for up to 24 hours. Empty: all of them run then.",
            text: oldest === null ? "" : String(oldest),
            placeholder: "30 minutes, or 2h",
            enter: "keep",
            run: (typed) => {
              const minutes = readAge(typed);
              if (typeof minutes === "string") return minutes;
              return put({ schedule: { ...schedule, maxDeliveryAgeMinutes: minutes } });
            },
          }),
      },
    ];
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
          half?.clear();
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
        writes: true,
        run: () =>
          askText("Title", draft.title, (title) => put({ title }), {
            placeholder: "What it is for",
            needed: "It needs a title.",
          }),
      },
      {
        ...formRow("prompt", "Prompt", oneLine(draft.prompt) || "not written yet"),
        writes: true,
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
      { ...formRow("when", "When", draft.when), writes: true, run: () => askWhen(draft) },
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
        writes: true,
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
      ...requestRows(draft),
      ...(half ? startOver(app, half) : []),
      ...(id === null
        ? [{ ...formAction("create", "Create task"), run: () => create(draft) }]
        : []),
    ];
  };

  app.open({
    kind: "form",
    title: id === null ? `New scheduled task on ${host.label}` : (shown?.title ?? "Scheduled task"),
    rows: () => {
      const draft = current();
      return draft ? rows(draft) : [];
    },
    closed: () => stop(),
  });
}
