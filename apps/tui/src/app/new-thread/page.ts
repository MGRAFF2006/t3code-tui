/** Ctrl+N: the box and the values a new thread starts with, taken from the thread that was open. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type { Draft, ModelChoice, Project, Signal } from "../../client/types.ts";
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
import { startingProject } from "./project.ts";
import { pickModels } from "./several.ts";
import { workspaceValues, workspaceWords } from "./workspaces.ts";

const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";
const NAMES = 14;
const VALUES = 20;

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
    : startingProject(app, options.folder);
  let project: Project | null = from?.project ?? null;
  let why = from?.why ?? "";
  let model: ModelSelection | null = carried?.model ?? app.target()?.model ?? null;
  /** null: as the project is set. */
  let permissions: RuntimeMode | null = carried?.runtimeMode ?? null;
  let mode: ProviderInteractionMode = "default";
  let workspace: Workspace = { kind: "project" };
  let branches: ReadonlyArray<Branch> = [];
  let models: Signal<ReadonlyArray<ModelChoice>> | null = null;
  let stopModels = () => {};
  let draft: Draft | null = null;
  let line: LineState = createLine({ multiline: true });
  let starting = false;
  /** One message for all of these, if there are any. */
  let several: ReadonlyArray<ModelSelection> = [];

  const useProject = (next: Project, note: string) => {
    const typed = lineText(line);
    const moved = draft !== null && typed !== "";
    if (moved) draft?.set("");
    project = next;
    why = note;
    draft = app.client.newDraft(next.environmentId, next.id);
    if (moved) draft.set(typed);
    else line = createLine({ text: draft.get(), multiline: true });
    workspace = { kind: "project" };
    branches = [];
    stopModels();
    models = app.client.modelsFor(next.environmentId, next.id);
    stopModels = models.subscribe(() => app.redraw("data"));
    void app.client.branches(next.environmentId, next.id).then((found) => {
      if (project !== next || !found.ok) return;
      branches = found.branches;
      app.redraw("data");
    });
    app.redraw();
  };
  if (project) useProject(project, why);
  workspace = options.workspace ?? workspace;

  const choices = () => models?.get() ?? [];
  const choice = () => choiceFor(choices(), model) ?? choiceFor(choices(), null);
  /** Several models would write over each other in one folder. */
  const ownWorktrees = (): Workspace | null =>
    several.length < 2 || workspace.kind === "worktree"
      ? null
      : {
          kind: "worktree",
          base: workspace.kind === "existing" ? workspace.branch : null,
          fromOrigin: null,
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
    if (several.length > 1 && branches.length === 0) {
      app.fail("Several models need a project with Git, so that each gets a worktree of its own.");
      return;
    }
    if (!isApproved && (ownWorktrees() ?? workspace).kind === "worktree") {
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
    const startWith = (one: ModelSelection | null) =>
      app.client.startThread({
        environmentId,
        projectId,
        text,
        model: one,
        workspace: ownWorktrees() ?? workspace,
        interactionMode: mode,
        ...(permissions === null ? {} : { runtimeMode: permissions }),
      });
    if (several.length > 1) {
      const wanted = several.length;
      void app
        .busy(`Starting ${wanted} threads`, Promise.all(several.map(startWith)))
        .then((all) => {
          starting = false;
          const failed = all.find((each) => !each.ok);
          const begun = all.filter((each) => each.ok).length;
          if (begun > 0 && lineText(line) === text) line = clearedLine(line);
          if (failed && !failed.ok) {
            app.fail(`${begun} of ${wanted} threads started. ${failed.message}`);
            return;
          }
          if (!stay) app.leave(page);
          app.say(`${wanted} threads started, one for each model.`);
        });
      return;
    }
    void app.busy("Starting", startWith(several[0] ?? model)).then((started) => {
      starting = false;
      if (!started.ok) {
        app.fail(started.message, () => start(stay));
        return;
      }
      // Only what was sent goes. More may have been typed meanwhile.
      if (lineText(line) === text) line = clearedLine(line);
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
            values: workspaceValues(branches, workspace, (next) => {
              workspace = next;
              app.redraw();
            }),
          },
        ];

  const page: NewThreadPage = {
    startAnother: () => start(true),
    chooseSeveral: () =>
      pickModels(app, {
        models: choices,
        chosen: () => (several.length > 0 ? several : choice() ? [choice()!.selection] : []),
        set: (next) => {
          several = next;
          if (next.length === 1) model = next[0]!;
          app.redraw();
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
        if (changed) draft?.set(lineText(line));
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
            app.redraw();
          },
        }),
        permissionGroup(choice(), permissions, (next) => {
          permissions = next;
          app.redraw();
        }),
        ...modeGroup(choice(), mode, (next) => {
          mode = next;
          app.redraw();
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
      const [place, note] = workspaceWords(ownWorktrees() ?? workspace, branches);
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
              picked ? fullName(picked) : models ? "Loading" : "",
              picked ? optionWords(picked, model) : "",
            ],
        [
          "Permissions",
          permissions === null ? "As the project is set" : PERMISSIONS[permissions],
          permissions === null ? "" : PERMISSION_NOTES[permissions],
        ],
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
    close: () => stopModels(),
  };
  return page;
}
