/** Ctrl+N: the box and the values a new thread starts with, taken from the thread that was open. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type { Draft, ModelChoice, NewThreadDefaults, Project, Signal } from "../../client/types.ts";
import { clearedLine, createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { bold, padded, quiet, QUIET } from "../../ui/blocks/text.ts";
import {
  choiceFor,
  fullName,
  modeGroup,
  modelGroups,
  optionWords,
  PERMISSION_NOTES,
  permissionGroup,
  PERMISSIONS,
} from "../options/groups.ts";
import type { App, OptionGroup, Page } from "../types.ts";
import { openAdd } from "../projects/add.ts";
import { cloningOf } from "../projects/clones.ts";
import { withLayout } from "./layout.ts";
import { begunFor, forgetBegun, keepBegun, lastBegun, notWider } from "./kept.ts";
import { startingProject } from "./project.ts";
import { pickModels } from "./several.ts";
import { workspaceValues, workspaceWords } from "./workspaces.ts";

const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";
const NAMES = 14;
const VALUES = 20;
const SAVE_AFTER_MS = 300;

export interface NewThreadPage extends Page {
  readonly startAnother: () => void;
  readonly chooseSeveral: () => void;
}

export function createNewThread(
  app: App,
  options: {
    /** The folder the program was started in. */
    readonly folder: string | null;
    readonly project?: Project | null;
    readonly workspace?: Workspace | null;
  },
): NewThreadPage {
  const carried = app.page().carries?.() ?? null;
  const from = options.project
    ? { project: options.project, why: options.project.path }
    : startingProject(app, options.folder, lastBegun(app));
  let project: Project | null = from?.project ?? null;
  let why = from?.why ?? "";
  let model: ModelSelection | null = carried?.model ?? app.target()?.model ?? null;
  /** null: as the project is set. */
  let permissions: RuntimeMode | null = carried?.runtimeMode ?? null;
  let mode: ProviderInteractionMode = "default";
  /** null: as the project is set. */
  let chosen: Workspace | null = null;
  let branches: ReadonlyArray<Branch> = [];
  let isRepository = true;
  let defaults: Signal<NewThreadDefaults | null> | null = null;
  let models: Signal<ReadonlyArray<ModelChoice>> | null = null;
  let stopModels = () => {};
  let draft: Draft | null = null;
  let line: LineState = createLine({ multiline: true });
  let starting = false;
  /** One message for all of these, if there are any. */
  let several: ReadonlyArray<ModelSelection> = [];
  /** The model was chosen here or comes back with a text, so another one must not take its place unasked. */
  let isWanted = false;
  /** Somebody changed a value, which is worth keeping without a text too. */
  let touched = false;
  let stopSaving: (() => void) | null = null;

  const save = () => {
    stopSaving?.();
    stopSaving = null;
    if (!project) return;
    const text = lineText(line);
    if (text === "" && !touched) {
      if (begunFor(app, project)) forgetBegun(app, project);
      return;
    }
    keepBegun(app, {
      environmentId: project.environmentId,
      projectId: project.id,
      text,
      model,
      several,
      permissions,
      mode,
      workspace: chosen,
    });
  };
  const saveSoon = () => {
    stopSaving ??= app.clock.later(SAVE_AFTER_MS, save);
  };
  const chose = () => {
    touched = true;
    save();
    app.redraw();
  };

  const useProject = (next: Project, note: string) => {
    const typed = lineText(line);
    const moved = project !== next && typed !== "" ? project : null;
    project = next;
    why = note;
    draft?.set("");
    draft = app.client.newDraft(next.environmentId, next.id);
    chosen = null;
    const begun = moved ? null : begunFor(app, next);
    if (begun) {
      ({ model, several, permissions, mode, workspace: chosen } = begun);
      isWanted = model !== null;
      touched = true;
    }
    if (!moved) line = createLine({ text: begun?.text ?? draft.get(), multiline: true });
    draft.set(lineText(line));
    if (moved) {
      forgetBegun(app, moved);
      save();
    }
    branches = [];
    isRepository = true;
    stopModels();
    models = app.client.modelsFor(next.environmentId, next.id);
    defaults = app.client.newThreadDefaults(next.environmentId, next.id);
    const stops = [models, defaults].map((each) => each.subscribe(() => app.redraw("data")));
    stopModels = () => {
      for (const stop of stops) stop();
    };
    void app.client.branches(next.environmentId, next.id).then((found) => {
      if (project !== next || !found.ok) return;
      branches = found.branches;
      isRepository = found.isRepository;
      app.redraw("data");
    });
    app.redraw();
  };
  if (project) {
    const first = project;
    project = null;
    useProject(first, why);
  }
  chosen = options.workspace ?? chosen;

  const choices = () => models?.get() ?? [];
  const choice = () => choiceFor(choices(), model) ?? choiceFor(choices(), null);
  const workspace = (): Workspace => {
    if (chosen !== null) return chosen;
    const own = defaults?.get()?.workspace === "worktree" && isRepository && !project?.scratch;
    return own ? { kind: "worktree", base: null, fromOrigin: null } : { kind: "project" };
  };
  /** A wanted model that is not there any more, by its name. */
  const lost = (): string | null => {
    const all = choices();
    if (all.length === 0) return null;
    const wanted = several.length > 1 ? several : isWanted && model ? [model] : [];
    return wanted.find((each) => choiceFor(all, each) === null)?.model ?? null;
  };
  /** What a new thread asks for, never more than was chosen. null: this model has nothing that narrow. */
  const permissionOf = (one: ModelChoice | null): RuntimeMode | null => {
    const wanted = permissions ?? defaults?.get()?.runtimeMode ?? null;
    return wanted === null ? null : notWider(wanted, one);
  };
  /** Several models would write over each other in one folder. */
  const ownWorktrees = (): Workspace | null => {
    const now = workspace();
    return several.length < 2 || now.kind === "worktree"
      ? null
      : {
          kind: "worktree",
          base: now.kind === "existing" ? now.branch : null,
          fromOrigin: null,
        };
  };

  /** Why it cannot start as it stands on the screen. */
  const obstacle = (): string | null => {
    const gone = lost();
    if (gone !== null) return `${gone} is not there any more. ^O chooses another model.`;
    if (!defaults?.get() || choices().length === 0)
      return "The settings of this machine are still loading. Your text stays here.";
    const all = several.length > 1 ? several.map((each) => choiceFor(choices(), each)) : [choice()];
    for (const one of all) {
      if (one?.unavailable) return one.unavailable;
      if (one && permissionOf(one) === null)
        return `${fullName(one)} has no permission as narrow as you chose. ^O changes one of them.`;
    }
    return null;
  };

  const start = (stay: boolean, isApproved = false) => {
    const text = lineText(line);
    if (starting) return;
    if (!project) {
      app.fail("Choose a project first, with ^O.");
      return;
    }
    if (text.trim() === "") {
      app.fail("Write what the agent should do first.");
      return;
    }
    const { environmentId, id: projectId } = project;
    const cloning = cloningOf(app, environmentId, projectId);
    if (cloning !== null) {
      app.fail(`${cloning}. Your text stays here until it is done.`);
      return;
    }
    const problem = obstacle();
    if (problem !== null) {
      app.fail(problem);
      return;
    }
    if (several.length > 1 && branches.length === 0) {
      app.fail("Several models need a project with Git, so that each gets a worktree of its own.");
      return;
    }
    if (!isApproved && (ownWorktrees() ?? workspace()).kind === "worktree") {
      starting = true;
      const go = () => {
        starting = false;
        start(stay, true);
      };
      void withLayout(app, environmentId, projectId, go, () => {
        starting = false;
      });
      return;
    }
    starting = true;
    const startWith = (one: ModelSelection | null) => {
      const runtimeMode = permissionOf(choiceFor(choices(), one));
      return app.client.startThread({
        environmentId,
        projectId,
        text,
        model: one,
        workspace: ownWorktrees() ?? workspace(),
        interactionMode: mode,
        ...(runtimeMode === null ? {} : { runtimeMode }),
      });
    };
    const sent = () => {
      // Only what was sent goes. More may have been typed meanwhile.
      if (lineText(line) === text) line = clearedLine(line);
      if (!stay) touched = false;
      save();
    };
    if (several.length > 1) {
      const wanted = several.length;
      void app
        .busy(`Starting ${wanted} threads`, Promise.all(several.map(startWith)))
        .then((all) => {
          starting = false;
          const failed = all.find((each) => !each.ok);
          const begun = all.filter((each) => each.ok).length;
          if (begun > 0) sent();
          if (failed && !failed.ok) {
            app.fail(`${begun} of ${wanted} threads started. ${failed.message}`);
            return;
          }
          if (!stay) app.leave(page);
          app.say(`${wanted} threads started, one for each model.`);
        });
      return;
    }
    void app
      .busy("Starting", startWith(isWanted ? model : (choice()?.selection ?? null)))
      .then((started) => {
        starting = false;
        if (!started.ok) {
          app.fail(started.message, () => start(stay));
          return;
        }
        sent();
        if (!stay) app.openThread(started.ref);
        else app.say("Started. The box is free for the next one.");
      });
  };

  const projectGroup = (): OptionGroup => {
    const { projects, hosts } = app.overview();
    const label = (each: Project) =>
      hosts.length > 1
        ? (hosts.find((host) => host.environmentId === each.environmentId)?.label ?? "")
        : "";
    return {
      name: "Project",
      values: [
        ...projects
          .filter((each) => !each.scratch && !each.archived)
          .map((each) => ({
            key: `project:${each.environmentId}:${each.id}`,
            label: each.title,
            note: label(each),
            on: each === project,
            set: () => useProject(each, each.path),
          })),
        ...hosts
          .filter((host) => host.phase === "connected")
          .map((host) => ({
            key: `scratch:${host.environmentId}`,
            label: "No project",
            note: hosts.length > 1 ? host.label : "",
            terms: "scratch",
            on: project?.scratch === true && project.environmentId === host.environmentId,
            set: () =>
              void app.busy("Preparing", app.client.scratch(host.environmentId)).then((made) => {
                if (!made.ok) {
                  app.fail(made.message);
                  return;
                }
                const found = app
                  .overview()
                  .projects.find(
                    (each) =>
                      each.id === made.projectId && each.environmentId === host.environmentId,
                  );
                useProject(
                  found ?? {
                    environmentId: host.environmentId,
                    id: made.projectId,
                    title: "No project",
                    path: "",
                    scratch: true,
                    pinned: false,
                    archived: false,
                    threads: 0,
                    repository: false,
                  },
                  "a folder of its own",
                );
              }),
          })),
        {
          key: "project:add",
          label: "Add project",
          note: "a folder, or a repository to clone",
          terms: "clone new",
          on: false,
          set: () => openAdd(app, (added) => useProject(added, added.path)),
        },
      ],
    };
  };
  const workspaceGroup = (): ReadonlyArray<OptionGroup> =>
    !project || project.scratch
      ? []
      : [
          {
            name: "Workspace",
            values: workspaceValues(branches, workspace(), (next) => {
              chosen = next;
              chose();
            }),
          },
        ];

  const permissionWords = (picked: ModelChoice | null): readonly [string, string] => {
    const from = defaults?.get();
    const wanted = permissions ?? from?.runtimeMode;
    if (wanted === undefined) return ["Loading", ""];
    const now = permissionOf(picked);
    if (now === null) return [PERMISSIONS[wanted], "this model does not have it, ^O"];
    if (now !== wanted)
      return [PERMISSIONS[now], `because this model does not have “${PERMISSIONS[wanted]}”`];
    if (permissions !== null) return [PERMISSIONS[now], PERMISSION_NOTES[now]];
    return [
      PERMISSIONS[now],
      from?.runtimeModeFrom === "project" ? "from the project" : "from the machine's settings",
    ];
  };

  const page: NewThreadPage = {
    startAnother: () => start(true),
    chooseSeveral: () =>
      pickModels(app, {
        models: choices,
        chosen: () => (several.length > 0 ? several : choice() ? [choice()!.selection] : []),
        set: (next) => {
          several = next;
          if (next.length === 1) model = next[0]!;
          isWanted = true;
          chose();
        },
      }),
    key: "new-thread",
    title: () => ({ text: "New thread" }),
    places: () => ["new-thread", "write"],
    hints: () => [
      "new.start",
      "box.newLine",
      "app.options",
      "page.back",
      "new.another",
      "app.quit",
    ],
    status: () => ({ left: [], right: [] }),
    takesProject: (added) => useProject(added, added.path),
    line: () => ({
      state: line,
      placeholder: PLACEHOLDER,
      focused: true,
      change: (next) => {
        const changed = next.document !== line.document;
        line = next;
        if (!changed) return;
        draft?.set(lineText(line));
        saveSoon();
      },
      focus: () => {},
    }),
    options: () => ({
      title: "Options for the new thread",
      placeholder: "Type to filter: a project, worktree, sonnet, low",
      groups: () => [
        projectGroup(),
        ...workspaceGroup(),
        ...modelGroups({
          models: choices(),
          selection: choice() === null ? null : (model ?? choice()!.selection),
          setModel: (next) => {
            model = next;
            several = [];
            isWanted = true;
            chose();
          },
        }),
        permissionGroup(choice(), permissionOf(choice()), (next) => {
          permissions = next;
          chose();
        }),
        ...modeGroup(choice(), mode, (next) => {
          mode = next;
          chose();
        }),
      ],
    }),
    moves: {
      enter: () => start(false),
    },
    body: (surface) => {
      const { width, height } = surface;
      const { threads, hosts } = app.overview();
      const picked = choice();
      const [place, note] = workspaceWords(ownWorktrees() ?? workspace(), branches);
      const rows: ReadonlyArray<readonly [string, string, string]> = [
        ["Project", project?.title ?? "none yet", why],
        ...(project?.scratch ? [] : [["Workspace", place, note] as const]),
        several.length > 1
          ? [
              "Models",
              `${several.length} of them`,
              several.map((each) => choiceFor(choices(), each)?.label ?? each.model).join(", "),
            ]
          : [
              "Model",
              lost() ?? (picked ? fullName(picked) : models ? "Loading" : ""),
              lost() !== null
                ? "is not there any more, ^O chooses another"
                : picked
                  ? optionWords(picked, model)
                  : "",
            ],
        ["Permissions", ...permissionWords(picked)],
        ...(mode === "plan" ? [["Mode", "Plan", "it only plans until you say go"] as const] : []),
      ];
      const y = Math.max(0, Math.floor((height - rows.length - 5) / 2));
      surface.text(3, y, [bold("What should the agent do?")]);
      const here = hosts.find((host) => host.environmentId === project?.environmentId);
      const said =
        here && here.phase !== "connected"
          ? (here.problem ?? `Connecting to ${here.label}`)
          : threads.length === 0 && here
            ? `Connected to ${here.label}. There are no threads yet.`
            : hosts.length > 1 && here
              ? `On ${here.label}.`
              : "";
      surface.text(3, y + 1, said, QUIET, width - 4);
      rows.forEach(([name, value, about], index) => {
        surface.text(
          3,
          y + 3 + index,
          [quiet(padded(name, NAMES)), { text: padded(`${value} `, VALUES) }, quiet(about)],
          undefined,
          width - 4,
        );
      });
      surface.text(3, y + 4 + rows.length, [bold("^O"), quiet(" changes any of these")]);
      surface.hit({ x: 0, y: y + 3, width, height: rows.length }, (event) => {
        if (event.action !== "press") return false;
        app.table.run("app.options");
        return true;
      });
      return { above: 0, below: 0 };
    },
    close: () => {
      save();
      stopModels();
    },
  };
  return page;
}
