/** Ctrl+N: the box and the values a new thread starts with, taken from the thread that was open. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type { Draft, ModelChoice, NewThreadDefaults, Project, Signal } from "../../client/types.ts";
import { clearedLine, createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { insert } from "../../ui/editor/paste.ts";
import { place } from "../../ui/editor/state.ts";
import { shorten } from "../../ui/text/cells.ts";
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
import { earlyCommand } from "../conversation/commands.ts";
import { loadPieces, richNow, withPieces } from "../conversation/pieces.ts";
import { createSuggesting, type Suggesting } from "../conversation/suggestions.ts";
import { openAdd } from "../projects/add.ts";
import { whenLooked } from "../connect/looking.ts";
import { cloningOf } from "../projects/clones.ts";
import { folderHint } from "../projects/names.ts";
import { withLayout } from "./layout.ts";
import {
  endFlight,
  type Flight,
  flightOf,
  handOver,
  keepFlight,
  putBack,
  recoverFlight,
  together,
} from "./flight.ts";
import {
  type Begun,
  begunFor,
  forgetBegun,
  isReturning,
  keepBegun,
  lastBegun,
  lastText,
  noteLeft,
  notWider,
} from "./kept.ts";
import { canMove, placed, type Spot } from "./placement.ts";
import { FROM_FOLDER, scratchProject, startingProject } from "./project.ts";
import { pickModels } from "./several.ts";
import { createSoon } from "./soon.ts";
import { isFinding, keepUnplaced, noProject, unplaced } from "./unplaced.ts";
import { workspaceValues, workspaceWords } from "./workspaces.ts";

const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";
const NAMES = 14;
const VALUES = 20;
const SAVE_AFTER_MS = 300;

export interface NewThreadPage extends Page {
  readonly startAnother: () => void;
  readonly chooseSeveral: () => void;
  /** A start that was left alone failed, and its text comes back before what stands here. */
  readonly takeBack: (sent: Begun, text: string) => void;
}

const lineOf = (text: string): LineState => ({
  ...insert(createLine({ multiline: true }), withPieces(text)),
  undo: null,
});

export function createNewThread(
  app: App,
  options: {
    /** The folder the program was started in. */
    readonly folder: string | null;
    readonly project?: Project | null;
    readonly workspace?: Workspace | null;
    /** The new thread joins it once it is started. */
    readonly group?: { readonly id: string; readonly name: string } | null;
    /** There is no project and none will come by itself: to where one gets one. */
    readonly leadOn?: () => void;
  },
): NewThreadPage {
  recoverFlight(app);
  const { client } = app;
  const carried = app.page().carries?.() ?? null;
  const cameFrom = app.openKey();
  const from = options.project
    ? { project: options.project, why: options.project.path, workspace: null }
    : startingProject(app, options.folder, lastBegun(app), isReturning(app));
  /** The machine they come from. Of projects with the same name, its own is the likely one. */
  const home = app.target()?.ref.environmentId ?? from?.project.environmentId;
  let project: Project | null = from?.project ?? null;
  let why = from?.why ?? "";
  let model: ModelSelection | null = carried?.model ?? app.target()?.model ?? null;
  /** Chosen here by hand, for this project alone. null: as the project is set, wherever somebody comes from. */
  let permissions: RuntimeMode | null = null;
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
  /** One message for all of these, if there are any. */
  let several: ReadonlyArray<ModelSelection> = [];
  /** The model was chosen here or comes back with a text, so another one must not take its place unasked. */
  let isWanted = false;
  /** The person named the machine, so T3 chooses none. */
  let isMachineNamed = options.project != null;
  /** Somebody changed a value, which is worth keeping without a text too. */
  let touched = false;
  let stopSaving: (() => void) | null = null;
  /** The message this page has sent and not heard of yet. */
  let flight: Flight | null = null;
  let isClosed = false;
  /** Why the last start came to nothing. It stays on the page, because the next letter takes the notice away. */
  let refused: string | null = null;
  /** What else waits unsent, by its first words and its place, because this page shows only one project's. */
  let elsewhere: readonly [words: string, where: string] | null = null;
  /** What waited here when a text came along. Parted from it again, it stays for the next thread. */
  let waited = "";
  const lookElsewhere = () => {
    const last = lastText(app);
    const at = lastBegun(app);
    if (!last || !at || (at.environmentId === project?.environmentId && at.id === project.id)) {
      elsewhere = null;
      return;
    }
    const { hosts } = app.overview();
    const machine = hosts.find((host) => host.environmentId === at.environmentId)?.label;
    elsewhere = [
      `“${shorten(last.text.trim().split("\n")[0]!, VALUES - 3)}”`,
      `in ${at.title}${hosts.length > 1 && machine ? ` on ${machine}` : ""}, ^O leads there`,
    ];
  };

  const begunHere = (from: Project, text: string): Begun => ({
    environmentId: from.environmentId,
    projectId: from.id,
    text,
    model,
    several,
    ownPermissions: permissions,
    mode,
    workspace: chosen,
  });
  const save = () => {
    stopSaving?.();
    stopSaving = null;
    if (!project) {
      keepUnplaced(app, lineText(line));
      return;
    }
    if (flight) {
      keepFlight(app, flight);
      return;
    }
    const typed = lineText(line);
    const text = typed.includes(waited) ? typed : together(waited, typed);
    if (text !== "" || touched) keepBegun(app, begunHere(project, text));
    else if (begunFor(app, project)) forgetBegun(app, project);
  };
  /** The client's copy is what a message on its way was sent from, and it is only taken away with that message. */
  const toDraft = (text: string) => {
    if (!flightOf(app)) draft?.set(text);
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
    const wasNone = project === null;
    const typed = lineText(line);
    const moved = project !== next && typed !== "" ? project : null;
    project = next;
    why = note;
    toDraft("");
    draft = app.client.newDraft(next.environmentId, next.id);
    chosen = null;
    const before = permissions;
    permissions = begunFor(app, next)?.ownPermissions ?? null;
    const begun = moved ? null : begunFor(app, next);
    if (begun) {
      ({ model, several, mode, workspace: chosen } = begun);
      isWanted = model !== null;
      touched = true;
    }
    const kept = begun?.text ?? (flightOf(app) ? "" : draft.get());
    if (wasNone) {
      // Written before there was a project. The cursor stays where somebody types.
      const early = typed === "" ? unplaced(app) : typed;
      if (early === "" || kept !== "") line = lineOf(together(kept, early));
      else if (typed === "") line = lineOf(early);
      keepUnplaced(app, "");
      if (early !== "") saveSoon();
    } else if (!moved) line = lineOf(kept);
    else {
      // The text goes along, and what waits there already must not be written over.
      const left = typed.includes(waited) ? "" : waited;
      if (left === "") forgetBegun(app, moved);
      else keepBegun(app, { ...begunHere(moved, left), ownPermissions: before });
      waited = begunFor(app, next)?.text.trim() ?? "";
      if (waited !== "") {
        const both = insert(place(line, 0), withPieces(`${waited}\n`));
        line = place(both, both.document.text.length);
        app.say("What you wrote here before stands above it. ^Z parts them.");
      }
    }
    toDraft(lineText(line));
    if (moved) {
      save();
    }
    lookElsewhere();
    branches = [];
    isRepository = true;
    stopModels();
    models = app.client.modelsFor(next.environmentId, next.id);
    defaults = app.client.newThreadDefaults(next.environmentId, next.id);
    const stops = [models, defaults].map((each) =>
      each.subscribe(() => {
        app.redraw("data");
        soon.look();
      }),
    );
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
  let begunHereBefore = false;
  if (project) {
    const first = project;
    begunHereBefore = begunFor(app, first) !== null;
    project = null;
    useProject(first, why);
  }
  chosen = options.workspace ?? (begunHereBefore ? chosen : (from?.workspace ?? chosen));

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

  /** Until a project is known: the first one that is takes the text. */
  let stopFinding = () => {};
  const find = () => {
    if (project || isClosed) return;
    const found = isFinding(app) ? null : startingProject(app, options.folder, lastBegun(app));
    if (found) {
      stopFinding();
      useProject(found.project, found.why);
      chosen ??= found.workspace ?? null;
    }
    app.redraw("data");
    soon.look();
  };

  const isLoading = () => !defaults?.get() || choices().length === 0;
  /** Why it cannot start as it stands on the screen. */
  const obstacle = (): string | null => {
    const gone = lost();
    if (gone !== null) return `${gone} is not there any more. ^O chooses another model.`;
    // The rest is asked again once they are here.
    if (isLoading()) return null;
    const all = several.length > 1 ? several.map((each) => choiceFor(choices(), each)) : [choice()];
    for (const one of all) {
      if (one?.unavailable) return one.unavailable;
      if (one && permissionOf(one) === null)
        return `${fullName(one)} has no permission as narrow as you chose. ^O changes one of them.`;
    }
    return null;
  };

  /** T3 looks for the machine once it starts. */
  const movesOn = (at: Project, place: Workspace) =>
    !isMachineNamed &&
    several.length < 2 &&
    canMove(app, at, place, draft?.attachments.get().length ?? 0);

  /** The page is what the keys go to, sheets aside. */
  const isInFront = () => !isClosed && app.page() === page;

  const soon = createSoon(app, {
    environmentId: () => project?.environmentId,
    isFinding: () => project === null && isFinding(app),
    isLoading: () => project !== null && isLoading(),
    shown: () => {
      const picked = choice();
      const wanted = picked?.selection ?? model;
      const place = ownWorktrees() ?? workspace();
      // The branches come by themselves, so only what was chosen of them counts.
      const [kind, note] = workspaceWords(place, []);
      return {
        project: why === FROM_FOLDER ? null : (project?.title ?? null),
        model: wanted && `${wanted.instanceId}:${wanted.model}`,
        permissions: permissionOf(picked),
        workspace: note === "" ? kind : `${kind} ${note}`,
      };
    },
    isInFront,
  });
  if (!project) {
    line = lineOf(unplaced(app));
    stopFinding = app.client.overview.subscribe(find);
    whenLooked(app, find);
  }

  /** The start came to nothing: the text is back before what was typed since, wherever that is now. */
  const giveBack = (sent: Begun, typed: string, reason: string | null, again: () => void) => {
    endFlight(app);
    flight = null;
    const text = together(sent.text, typed);
    const open = app.page();
    if (!isClosed) {
      // Somebody may type on without having seen it, and that must not run into the text that came back.
      const rest = reason !== null && typed === "" ? "\n" : "";
      line = lineOf(`${text}${rest}`);
      toDraft(lineText(line));
      save();
    } else if (open.key === "new-thread") (open as NewThreadPage).takeBack(sent, text);
    else putBack(app, sent, text);
    if (reason !== null) {
      refused = reason;
      const where = isInFront() ? "" : " What you wrote is in “New thread” again.";
      // Trying again would also send what was only begun.
      app.fail(`${reason}${where}`, isInFront() && typed === "" ? again : undefined);
    }
    app.redraw();
  };

  const start = (stay: boolean) => {
    const command = flightOf(app) ? null : earlyCommand(lineText(line));
    if (command !== null) {
      if (command.name === "model") {
        changeLine(clearedLine(line));
        app.table.run("option.model");
        return;
      }
      mode = command.name === "plan" ? "plan" : "default";
      changeLine({ ...insert(createLine({ multiline: true }), withPieces(command.rest)) });
      chose();
      if (command.rest === "") return;
    }
    const text = lineText(line).trimEnd();
    if (flightOf(app)) {
      app.say("The last one is still starting. Your text stays here.");
      return;
    }
    if (!project && !isFinding(app)) {
      if (options.leadOn) options.leadOn();
      else app.fail("Choose a project first, with ^O.");
      return;
    }
    if (text.trim() === "") {
      app.fail("Write what the agent should do first.");
      return;
    }
    if (!project) {
      soon.wait(() => start(stay));
      return;
    }
    const from = project;
    const { environmentId, id: projectId } = from;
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
    if (isLoading()) {
      soon.wait(() => start(stay));
      return;
    }
    if (several.length > 1 && branches.length === 0) {
      app.fail("Several models need a project with Git, so that each gets a worktree of its own.");
      return;
    }
    // What was chosen at this moment counts, whatever somebody changes while it is on its way.
    const place = ownWorktrees() ?? workspace();
    const chosenModels =
      several.length > 1 ? several : [isWanted ? model : (choice()?.selection ?? null)];
    const inputs = chosenModels.map((one) => {
      const runtimeMode = permissionOf(choiceFor(choices(), one));
      return {
        environmentId,
        projectId,
        text,
        model: one,
        workspace: place,
        interactionMode: mode,
        ...(runtimeMode === null ? {} : { runtimeMode }),
      };
    });

    refused = null;
    const isHere = app.here();
    if (text.includes(waited)) waited = "";
    const sent = begunHere(from, text);
    toDraft(text);
    line = clearedLine(line);
    let left: string | null = null;
    const typed = () => left ?? lineText(line);
    flight = {
      begun: sent,
      typed: () => {
        // The page can go while the message is on its way. Then this is all there will be.
        if (isClosed) left ??= lineText(line);
        return typed();
      },
    };
    forgetBegun(app, from);
    keepFlight(app, flight);
    const again = () => start(stay);
    const join = async (started: Awaited<ReturnType<App["client"]["startThread"]>>) => {
      const { group } = options;
      if (!started.ok || !group) return started;
      const joined = await app.client.setGroup([started.ref], { id: group.id });
      // The thread runs all the same, so this must not look like a start that failed.
      if (!joined.ok) app.whenQuiet(`It is not in ${group.name}. ${joined.message}`);
      return started;
    };

    const launch = (at: Spot) => {
      const isMoved = at.environmentId !== environmentId;
      if (isMoved && flight) {
        // The client sends what stands in the box of the place it starts in.
        client.newDraft(environmentId, projectId).set("");
        client.newDraft(at.environmentId, at.projectId).set(text);
        flight = { ...flight, begun: { ...sent, ...at } };
        keepFlight(app, flight);
      }
      const cameBack = (since: string, reason: string | null) => {
        if (isMoved) client.newDraft(at.environmentId, at.projectId).set("");
        giveBack(sent, since, reason, again);
      };
      if (place.kind === "worktree")
        void withLayout(
          app,
          at.environmentId,
          at.projectId,
          () => send(at, cameBack),
          () => cameBack(typed(), null),
          isHere,
        );
      else send(at, cameBack);
      app.redraw();
    };
    const send = (at: Spot, cameBack: (since: string, reason: string | null) => void) => {
      const count = inputs.length;
      void app
        .busy(
          count === 1 ? "Starting" : `Starting ${count} threads`,
          Promise.all(inputs.map((input) => client.startThread({ ...input, ...at }).then(join))),
        )
        .then((all) => {
          const failed = all.find((each) => !each.ok);
          const started = all.flatMap((each) => (each.ok ? [each.ref] : []));
          const since = typed();
          if (started.length === 0) {
            cameBack(since, failed && !failed.ok ? failed.message : null);
            return;
          }
          endFlight(app);
          flight = null;
          const wasInFront = isInFront();
          const [ref] = started;
          if (stay || count > 1) {
            if (isClosed) putBack(app, sent, since);
            else {
              toDraft(since);
              save();
            }
          } else {
            handOver(app, ref!, since);
            line = clearedLine(line);
            touched = false;
            toDraft("");
            save();
          }
          if (failed && !failed.ok) {
            app.fail(`${started.length} of ${count} threads started. ${failed.message}`);
            return;
          }
          if (count > 1) {
            if (!stay && since === "" && !isClosed) app.leave(page);
            app.say(`${count} threads started, one for each model.`);
          } else if (stay) app.say("Started. The box is free for the next one.");
          else if (wasInFront) app.openThread(ref!);
          else {
            // Whoever went on to something else is not pulled away from it.
            if (!isClosed) app.leave(page);
            app.whenQuiet("Started. The thread is in the list.");
          }
        });
    };
    const [only] = chosenModels;
    const here = { environmentId, projectId };
    if (movesOn(from, place) && only !== undefined) void placed(app, here, only).then(launch);
    else launch(here);
  };

  const changeLine = (next: LineState) => {
    const changed = next.document !== line.document;
    line = next;
    if (!changed) return;
    toDraft(lineText(line));
    saveSoon();
  };
  let suggesting: { readonly about: string; readonly now: Suggesting } | null = null;
  /** They belong to the project and the model that stand on the page, and are made again when one of them changes. */
  const suggestions = (): Suggesting | null => {
    const selection = several[0] ?? (isWanted ? model : null) ?? choice()?.selection ?? null;
    const about =
      project && selection
        ? `${project.environmentId}:${project.id}:${selection.instanceId}:${selection.model}`
        : null;
    if (suggesting?.about === about) return suggesting?.now ?? null;
    suggesting?.now.close();
    suggesting = null;
    if (!project || !selection || about === null) return null;
    const { environmentId, id: projectId } = project;
    const now = createSuggesting({
      box: { line: () => line, mode: () => null, rich: richNow, change: changeLine },
      isNew: true,
      // Files are named from the top of the project, so they are the same ones in a new worktree.
      start: () => client.suggest({ environmentId, projectId, model: selection }),
      isAsked: () => false,
      submit: () => start(false),
      redraw: () => app.redraw(),
    });
    suggesting = { about, now };
    now.follow();
    return now;
  };
  void loadPieces().then(() => {
    // A text that came back before this was there has its links written out.
    if (isClosed || line.undo !== null || line.document.pieces.length > 0) return;
    line = lineOf(lineText(line));
    app.redraw();
  });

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
          .toSorted((a, b) => Number(b.environmentId === home) - Number(a.environmentId === home))
          .map((each) => ({
            key: `project:${each.environmentId}:${each.id}`,
            label: each.title,
            note: [folderHint(app, each), label(each)].filter(Boolean).join("  "),
            terms: `${folderHint(app, each) ?? ""} ${label(each)}`,
            on: each === project,
            set: () => {
              isMachineNamed = true;
              useProject(each, each.path);
            },
          })),
        ...hosts
          .filter((host) => host.phase === "connected")
          .map((host) => ({
            key: `scratch:${host.environmentId}`,
            label: "No project",
            note: hosts.length > 1 ? host.label : "",
            terms: `scratch ${host.label}`,
            on: project?.scratch === true && project.environmentId === host.environmentId,
            set: () =>
              void scratchProject(app, host.environmentId).then((found) => {
                if (found) useProject(found, "a folder of its own");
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

  /** What only the machine knows. Without it nothing is on its way, so "Loading" would never end. */
  const unknown = (): readonly [string, string] => {
    const host = app.overview().hosts.find((each) => each.environmentId === project?.environmentId);
    return host?.phase === "connected"
      ? ["Loading", ""]
      : ["not known", `until ${host?.label ?? "its machine"} is connected`];
  };
  const permissionWords = (picked: ModelChoice | null): readonly [string, string] => {
    const from = defaults?.get();
    const wanted = permissions ?? from?.runtimeMode;
    if (wanted === undefined) return unknown();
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
    takeBack: (sent, text) => {
      if (project?.environmentId !== sent.environmentId || project.id !== sent.projectId) {
        putBack(app, sent, text);
        return;
      }
      line = lineOf(together(text, lineText(line)));
      toDraft(lineText(line));
      save();
    },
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
    before: (event) => {
      // Any key takes a start that waits back. Esc does no more than that.
      if (soon.takeBack() && event.type === "key" && event.key === "escape") {
        app.say("Not started. Your text stays here.");
        return true;
      }
      return event.type === "key" && suggestions()?.key(event) === true;
    },
    dock: () => suggestions()?.dock() ?? null,
    hints: () =>
      suggestions()?.open()
        ? [
            { keys: "Enter", label: suggestions()!.enterWords() },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "close" },
          ]
        : ["new.start", "box.newLine", "app.options", "page.back", "new.another", "app.quit"],
    status: () => ({ left: [], right: [] }),
    takesProject: (added) => useProject(added, added.path),
    line: () => ({
      state: line,
      placeholder: PLACEHOLDER,
      focused: true,
      change: (next) => {
        changeLine(next);
        suggestions()?.follow();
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
      const none = noProject(app);
      const here = hosts.find((host) => host.environmentId === project?.environmentId);
      const isPlaced = hosts.length > 1 && project !== null && movesOn(project, workspace());
      const rows: ReadonlyArray<readonly [string, string, string]> = [
        [
          "Project",
          project?.title ?? none[0],
          project === null
            ? none[1]
            : [
                // The same project can be on several machines.
                here && !isPlaced ? `on ${here.label}` : null,
                why !== project.path ? folderHint(app, project) : null,
                why,
              ]
                .filter(Boolean)
                .join(", "),
        ],
        ...(project?.scratch ? [] : [["Workspace", place, note] as const]),
        ...(options.group ? [["Group", options.group.name, ""] as const] : []),
        several.length > 1
          ? [
              "Models",
              `${several.length} of them`,
              several.map((each) => choiceFor(choices(), each)?.label ?? each.model).join(", "),
            ]
          : [
              "Model",
              lost() ?? (picked ? fullName(picked) : unknown()[0]),
              lost() !== null
                ? "is not there any more, ^O chooses another"
                : picked
                  ? optionWords(picked, model, true)
                  : unknown()[1],
            ],
        ["Permissions", ...permissionWords(picked)],
        ...(elsewhere ? [["Not sent", ...elsewhere] as const] : []),
        ...(mode === "plan" ? [["Mode", "Plan", "it only plans until you say go"] as const] : []),
      ];
      const y = Math.max(0, Math.floor((height - rows.length - 5) / 2));
      surface.text(3, y, [bold("What should the agent do?")]);
      const said =
        here && here.phase !== "connected"
          ? (here.problem ?? `Connecting to ${here.label}`)
          : threads.length === 0 && here
            ? `Connected to ${here.label}. There are no threads yet.`
            : isPlaced
              ? "On the machine with the most free room."
              : "";
      if (refused === null) surface.text(3, y + 1, said, QUIET, width - 4);
      else surface.text(3, y + 1, `It did not start. ${refused}`, { ink: "failed" }, width - 4);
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
      isClosed = true;
      soon.takeBack();
      save();
      if (project && lineText(line).trim() !== "") noteLeft(app, cameFrom);
      stopModels();
      stopFinding();
      suggesting?.now.close();
    },
  };
  return page;
}
