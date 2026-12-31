/** Ctrl+N: the box and the values a new thread starts with, taken from the thread that was open. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { TerminalEvent } from "../../term/types.ts";
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type {
  Draft,
  ModelChoice,
  NewThreadDefaults,
  Project,
  Signal,
  ThreadRef,
} from "../../client/types.ts";
import {
  clearedLine,
  createLine,
  type LineState,
  lineText,
  updateLine,
} from "../../ui/blocks/line.ts";
import { join } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { place } from "../../ui/editor/state.ts";
import { withSpoken } from "../voice/spoken.ts";
import { choiceFor, fullName, modeGroup, modelGroups, permissionGroup } from "../options/groups.ts";
import { mayNot } from "../rights.ts";
import type { App, OptionGroup, Page } from "../types.ts";
import { earlyCommand } from "../conversation/commands.ts";
import { loadPieces, withPieces } from "../conversation/pieces.ts";
import { TAB_WRITES } from "../conversation/status.ts";
import { OTHER_DRAFT, type StashBox } from "../conversation/stash.ts";
import type { FileDesk } from "../conversation/types.ts";
import { whenLooked } from "../connect/looking.ts";
import { cloningOf } from "../projects/clones.ts";
import { createNewFiles } from "./files.ts";
import { endFlight, handOver, keepFlight, onlyFirst, recoverFlights } from "./flight.ts";
import {
  asideOf,
  type Begun,
  type Choices,
  choicesFor,
  type Flight,
  flightOf,
  forgetChoices,
  isReturning,
  isSamePlace,
  keepChoices,
  lastBegun,
  lastText,
  noteLeft,
  notWider,
  placeOf,
  putBack,
  together,
} from "./kept.ts";
import { launch } from "./launch.ts";
import { createNamed } from "./named.ts";
import { canMove } from "./placement.ts";
import { FROM_FOLDER, startingProject } from "./project.ts";
import { projectGroup } from "./project-group.ts";
import { pickModels } from "./several.ts";
import { createSoon } from "./soon.ts";
import { isFinding, keepUnplaced, unplaced } from "./unplaced.ts";
import { drawValues, type Values } from "./values.ts";
import { workspaceValues, workspaceWords } from "./workspaces.ts";

const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";
const SAVE_AFTER_MS = 300;

export interface NewThreadPage extends Page {
  readonly fileDesk: FileDesk;
  readonly startAnother: () => void;
  readonly chooseSeveral: () => void;
  /** What a link to this text can say about it. */
  readonly about: () => Pick<Begun, "environmentId" | "projectId" | "model"> | null;
  /** For what was put aside: the box, and what shows what is in it then. */
  readonly stashBox: () => StashBox | null;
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
  recoverFlights(app);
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
  /** What was chosen by hand on this page, by project, for whoever goes there and back. */
  const chosenIn = new Map<string, Pick<Choices, "permissions" | "workspace">>();
  const nameOf = ({ environmentId, id }: Project) => `${environmentId}:${id}`;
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
  /** What else waits unsent, because this page shows only one project's. */
  let elsewhere: Values["elsewhere"] = null;
  /** What waited here when a text came along. Parted from it again, it stays for the next thread. */
  let waited = "";
  const lookElsewhere = () => {
    const at = lastBegun(app);
    const last = lastText(app);
    const text = last?.text ?? "";
    const isHere = at !== null && project !== null && nameOf(at) === nameOf(project);
    elsewhere = at === null || isHere ? null : { text, files: last?.files ?? 0, project: at };
  };

  const choicesHere = (): Choices => ({
    // One that this machine does not have was not chosen for it.
    model: isWanted || choiceFor(choices(), model) !== null ? model : null,
    several,
    permissions,
    mode,
    workspace: chosen,
  });
  const begunHere = (from: Project, text: string): Begun => ({
    ...placeOf(from),
    ...choicesHere(),
    text,
    files: files.count(),
  });
  const save = () => {
    stopSaving?.();
    stopSaving = null;
    const typed = lineText(line);
    if (!project) {
      keepUnplaced(app, typed);
      return;
    }
    const place = placeOf(project);
    asideOf(app, place).set(typed.includes(waited) ? "" : waited);
    if (flight) keepFlight(app, flight);
    else if (typed !== "" || touched || files.count() > 0)
      keepChoices(app, place, { ...choicesHere(), text: typed });
    else forgetChoices(app, place);
  };
  /** A message on its way was sent from the client's copy, which is only taken away with that message. */
  const toDraft = (text: string) => {
    if (!flightOf(app)) draft?.set(text);
  };
  const saveSoon = () => {
    stopSaving ??= app.clock.later(SAVE_AFTER_MS, save);
  };
  const files = createNewFiles(app, {
    project: () => project,
    line: () => line,
    setLine: (next) => {
      line = next;
    },
    change: (next) => changeLine(next),
    plain: (text) => changeLine(updateLine(line, { type: "paste", text } as TerminalEvent).state),
    isStarting: () => flightOf(app) !== null,
    changed: () => {
      saveSoon();
      app.redraw();
    },
    isClosed: () => isClosed,
  });
  /** A text without what was typed since it was read. Its files stand before it. */
  const showText = (text: string) => {
    line = lineOf(text);
    files.textRead();
    files.show();
  };
  const chose = () => {
    touched = true;
    save();
    app.redraw();
  };

  const useProject = (next: Project, note: string) => {
    // The project it is in already, chosen again: everything stays as it is.
    if (project !== null && isSamePlace(placeOf(project), placeOf(next))) {
      project = next;
      why = note;
      app.redraw();
      return;
    }
    const wasNone = project === null;
    const typed = lineText(line);
    const moved = project !== next && (typed !== "" || files.count() > 0) ? project : null;
    if (project !== null && project !== next)
      chosenIn.set(nameOf(project), { permissions, workspace: chosen });
    const before = moved === null ? null : { ...choicesHere(), left: draft };
    toDraft("");
    project = next;
    why = note;
    draft = app.client.newDraft(next.environmentId, next.id);
    draft.takeOver();
    const aside = asideOf(app, placeOf(next));
    aside.takeOver();
    // What another window of this person left for the same project does not get lost, and is not mixed in either.
    const others = [draft, aside].reduce(
      (sum, box) =>
        box.get() === "" && box.attachments.get().length === 0
          ? sum
          : sum + app.client.stashOthers(box, next.environmentId),
      0,
    );
    if (others > 0) app.say(OTHER_DRAFT, true);
    const kept = flightOf(app) ? "" : together(aside.get(), draft.get());
    files.use(draft, moved !== null);
    const begun = choicesFor(app, placeOf(next), kept);
    ({ permissions, workspace: chosen } = chosenIn.get(nameOf(next)) ??
      begun ?? { permissions: null, workspace: null });
    if (begun && !moved) {
      ({ model, several, mode } = begun);
      isWanted = model !== null;
      touched = true;
    }
    if (wasNone) {
      // Written before there was a project. The cursor stays where somebody types.
      const early = typed === "" ? unplaced(app) : typed;
      if (early === "" || kept !== "" || typed === "") showText(together(kept, early));
      else files.show();
      keepUnplaced(app, "");
      if (early !== "") saveSoon();
    } else if (!moved) showText(kept);
    else {
      // The text goes along, and what waits there already must not be written over.
      const left = typed.includes(waited) ? "" : waited;
      asideOf(app, placeOf(moved)).set("");
      if (!flightOf(app)) before?.left?.set(left);
      const isLeft = left !== "" || (before?.left?.attachments.get().length ?? 0) > 0;
      if (before && isLeft) keepChoices(app, placeOf(moved), { ...before, text: left });
      else forgetChoices(app, placeOf(moved));
      waited = kept.trim();
      const waitedFiles = files.waiting();
      if (waited !== "" || waitedFiles.text !== "") {
        const front = waited === "" ? waitedFiles : join(waitedFiles, withPieces(`${waited}\n`));
        const both = insert(place(line, 0), front);
        line = place(both, both.document.text.length);
        app.say("What you wrote here before stands above it. ^Z parts them.");
      }
    }
    toDraft(lineText(line));
    if (moved) save();
    else if (!flightOf(app)) aside.set("");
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
    project = null;
    useProject(first, why);
    begunHereBefore = touched;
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
    const refused = mayNot(app, project?.environmentId, "orchestration:operate");
    if (refused !== null) return `${refused} Your text stays here.`;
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
    // A permission chosen by hand is for this machine.
    permissions === null &&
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
  const giveBack = (
    sent: Begun,
    typed: string,
    reason: string | null,
    listed: ReadonlyArray<ThreadRef>,
    again: () => void,
  ) => {
    flight = null;
    const isIts = project !== null && isSamePlace(placeOf(project), sent);
    // Two different messages do not run into each other. The one that was sent waits in the list then.
    const isFree = !isClosed && isIts && typed.trim() === "" && files.count() === 0;
    if (listed.length > 0 && !app.client.takeBackStarts(listed, isFree ? sent : null)) {
      if (several.length > 1) {
        model = several[0]!;
        several = [];
      }
      if (isClosed) putBack(app, onlyFirst(sent), typed);
      else save();
      endFlight(app);
      files.takeBack();
      if (!isClosed) toDraft(lineText(line));
      app.fail(`${reason ?? "It did not start."} It waits in the list as “Not sent”.`);
      app.redraw();
      return;
    }
    const text = together(sent.text, typed);
    const open = app.page();
    if (isClosed && open.key !== "new-thread") putBack(app, sent, text);
    endFlight(app);
    files.takeBack();
    if (!isClosed) {
      // Somebody may type on without having seen it, and that must not run into the text that came back.
      const rest = reason !== null && typed === "" ? "\n" : "";
      showText(`${text}${rest}`);
      toDraft(lineText(line));
      save();
    } else if (open.key === "new-thread") (open as NewThreadPage).takeBack(sent, text);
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
      showText(command.rest);
      toDraft(lineText(line));
      chose();
      if (command.rest === "") return;
    }
    // A file at the beginning leaves its space there.
    const text = lineText(line).trimEnd().replace(/^ +/u, "");
    if (flightOf(app)) {
      app.say("The last one is still starting. Your text stays here.");
      return;
    }
    if (!project && !isFinding(app)) {
      if (options.leadOn) options.leadOn();
      else app.fail("Choose a project first, with ^O.");
      return;
    }
    if (text.trim() === "" && files.count() === 0) {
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
    if (text.includes(waited)) waited = "";
    files.settle();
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
    forgetChoices(app, placeOf(from));
    asideOf(app, placeOf(from)).set(waited);
    keepFlight(app, flight);
    const [only] = chosenModels;
    launch(app, {
      inputs,
      sent,
      group: options.group ?? null,
      place: movesOn(from, place) && only !== undefined ? { for: only } : null,
      typed,
      keep: (next) => {
        flight = next;
        keepFlight(app, next);
      },
      flight: () => flight,
      failed: (since, reason, listed) => giveBack(sent, since, reason, listed, () => start(stay)),
      started: (started, since, failure) => {
        const count = inputs.length;
        if (count > 1) {
          ({ model, several } = onlyFirst(sent));
          isWanted = true;
        }
        endFlight(app);
        flight = null;
        files.takeBack();
        const wasInFront = isInFront();
        const [ref] = started;
        if (stay || count > 1) {
          if (isClosed) putBack(app, onlyFirst(sent), since);
          else {
            toDraft(since);
            // Kept with another text, but not for a thread nobody has begun yet.
            touched = false;
            save();
          }
        } else {
          handOver(app, ref!, since);
          line = clearedLine(line);
          touched = false;
          permissions = null;
          toDraft("");
          save();
        }
        if (failure !== null) {
          app.fail(`${started.length} of ${count} threads started. ${failure}`);
          return;
        }
        if (count > 1) {
          if (!stay && since === "" && !isClosed) app.leave(page);
          app.say(`${count} threads started, one for each model.`);
        } else if (stay) {
          app.markInList(ref!);
          const { group } = options;
          const where = group
            ? `It is in ${group.name}.`
            : app.settings().listParts === "working"
              ? "It is the first one under Working."
              : "It is in the list.";
          app.say(`Started. ${where}`);
        } else if (wasInFront) app.anyway(() => app.openThread(ref!));
        else {
          // Whoever went on to something else is not pulled away from it.
          if (!isClosed) app.leave(page);
          app.whenQuiet("Started. The thread is in the list.");
        }
      },
    });
  };

  const changeLine = (next: LineState) => {
    const changed = next.document !== line.document;
    line = next;
    if (!changed) return;
    files.changed();
    toDraft(lineText(line));
    saveSoon();
  };
  const suggestions = createNamed(app, {
    about: () => ({
      project,
      model: several[0] ?? (isWanted ? model : null) ?? choice()?.selection ?? null,
    }),
    line: () => line,
    change: changeLine,
    submit: () => start(false),
  });
  void loadPieces().then(() => {
    // A text that came back before this was there has its links written out.
    if (isClosed || line.undo !== null || line.document.pieces.length > 0) return;
    line = lineOf(lineText(line));
    app.redraw();
  });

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

  const page: NewThreadPage = {
    takeBack: (sent, text) => {
      if (project === null || !isSamePlace(placeOf(project), sent)) {
        putBack(app, sent, text);
        return;
      }
      showText(together(text, lineText(line)));
      toDraft(lineText(line));
      save();
    },
    startAnother: () => start(true),
    about: () => project && { ...placeOf(project), model: choicesHere().model },
    stashBox: () =>
      draft &&
      project && {
        draft,
        environmentId: project.environmentId,
        isEmpty: () => lineText(line) === "" && files.count() === 0 && !flightOf(app),
        show: () => {
          showText(draft?.get() ?? "");
          save();
          app.redraw();
        },
      },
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
      if (event.type === "paste") {
        files.paste(event.text);
        suggestions.now()?.follow();
        return true;
      }
      return event.type === "key" && suggestions.now()?.key(event) === true;
    },
    dock: () => suggestions.now()?.dock() ?? null,
    hints: () =>
      suggestions.now()?.open()
        ? [
            { keys: "Enter", label: suggestions.now()!.enterWords() },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "close" },
          ]
        : [
            "new.start",
            ...(files.failed() === null ? [] : ["app.goOn"]),
            "box.newLine",
            "app.options",
            "page.back",
            "box.stash",
            "new.another",
            "app.quit",
          ],
    status: files.status,
    goOn: () => {
      const failed = files.failed();
      return failed && { words: "upload again", run: failed.retry };
    },
    fileDesk: files.desk,
    dictation: () =>
      project && {
        environmentId: project.environmentId,
        projectId: project.id,
        put: (text) => {
          changeLine(withSpoken(line, text));
          if (isClosed) save();
          app.say(`Written into “New thread”. Nothing is sent yet.`);
        },
      },
    takesProject: (added) => useProject(added, added.path),
    line: () => ({
      state: line,
      placeholder: PLACEHOLDER,
      idle: TAB_WRITES,
      focused: true,
      change: (next) => {
        changeLine(next);
        suggestions.now()?.follow();
      },
      focus: () => {},
    }),
    options: () => ({
      title: "Options for the new thread",
      placeholder: "Type to filter: a project, worktree, sonnet, low",
      groups: () => [
        projectGroup(app, project, {
          home,
          use: (next, why, isNamed) => {
            if (isNamed) isMachineNamed = true;
            useProject(next, why);
          },
        }),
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
      drawValues(surface, app, {
        project,
        why,
        workspace: workspaceWords(ownWorktrees() ?? workspace(), branches),
        group: options.group?.name ?? null,
        several: several.map((each) => choiceFor(choices(), each)?.label ?? each.model),
        lost: lost(),
        picked: choice(),
        model,
        permissions: {
          wanted: permissions ?? defaults?.get()?.runtimeMode ?? null,
          given: permissionOf(choice()),
          isChosen: permissions !== null,
          from: defaults?.get()?.runtimeModeFrom ?? null,
        },
        elsewhere,
        isPlan: mode === "plan",
        isPlaced: project !== null && movesOn(project, workspace()),
        refused,
      });
      return { above: 0, below: 0 };
    },
    close: () => {
      isClosed = true;
      soon.takeBack();
      save();
      if (project && (lineText(line).trim() !== "" || files.count() > 0)) noteLeft(app, cameFrom);
      stopModels();
      stopFinding();
      files.close();
      suggestions.close();
    },
  };
  return page;
}
