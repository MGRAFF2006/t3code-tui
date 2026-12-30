/** The running program: pages, sheets and results, drawn as one screen. */
import type { Terminal, TerminalEvent } from "../../term/types.ts";
import { drawHints } from "../../ui/blocks/bars.ts";
import { takeMark } from "../../ui/blocks/marks.ts";
import { bold, inked, quiet } from "../../ui/blocks/text.ts";
import type { OwnRenderer } from "../../ui/renderer.ts";
import { shorten } from "../../ui/text/cells.ts";
import { wrap } from "../../ui/text/wrap.ts";
import type { Rect, Span, Surface } from "../../ui/types.ts";
import type { Result, T3Client, ThreadRef } from "../../client/types.ts";
import { createAlerts } from "../alerts/alerts.ts";
import { areas } from "../areas.ts";
import { createConversation } from "../conversation/page.ts";
import { createLinkedThread } from "../environments/linked-thread.ts";
import { createNothing } from "../threads/nothing.ts";
import { createThreadList } from "../threads/page.ts";
import { waiting } from "../threads/state.ts";
import { createSteady } from "../threads/steady.ts";
import { nameOf } from "../keys.ts";
import type { Settings, SettingsFile } from "../settings.ts";
import type { Action, App, Clock, Page, Sheet } from "../types.ts";
import { drawPage } from "./draw.ts";
import { createFeedback } from "./feedback.ts";
import { createGuard, guardedClock, type Note } from "./guard.ts";
import { createHere } from "./here.ts";
import { noteWork } from "../connect/known.ts";
import { isSmall, layoutOf, tooSmall } from "./layout.ts";
import { route, type RouteHost } from "./route.ts";
import { enterIfDue, openSheet, type OpenSheet, rowsOf, sheetHints } from "./sheets.ts";
import { createStack } from "./stack.ts";
import { createSteadyMark } from "./steady-mark.ts";
import { actionFor, createTable, hintsOf } from "./table.ts";
import { createTrail, type Visit } from "./trail.ts";
import { createUndo, pageOf, undoneWords } from "./undo.ts";

const SECOND = 1_000;
const MINUTE = 60_000;
/** Letters of a title in front of what failed. */
const NAMED = 32;
const SLOW_MS = 300;
const MISTAKE =
  "This did not work because of a mistake in this client. Check whether it went through.";

export interface AppOptions {
  readonly terminal: Terminal;
  readonly renderer: OwnRenderer;
  readonly client: T3Client;
  readonly settings: SettingsFile;
  readonly clock: Clock;
  /** The folder the program was started in. */
  readonly folder: string | null;
  readonly quit: () => void;
  /** Writes down a mistake of this client that did not end the program, and says where. */
  readonly note?: Note;
}

export interface RunningApp extends App {
  readonly stop: () => void;
}

const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;

export function createApp(options: AppOptions): RunningApp {
  const { terminal, renderer, client } = options;
  const clock = guardedClock(options.clock, () => guard);
  let settings = options.settings.read();
  const stack = createStack();
  const undo = createUndo();
  const redraw = (reason: "input" | "data" = "input") => renderer.request(reason);
  const feedback = createFeedback(clock, redraw);
  const guard = createGuard({
    note: options.note,
    fail: (text) => feedback.show({ text, kind: "failed", run: null }),
    leave: (page) => stack.leave(page),
  });
  renderer.onMistake(guard.broke);
  let sheets: ReadonlyArray<OpenSheet> = [];
  let busy: string | (() => string) | null = null;
  let usedAt = clock.now();
  /** When something was last said or on its way. */
  let stirredAt = clock.now();
  const busyWords = () => (typeof busy === "function" ? busy() : busy);
  let visited: ReadonlyArray<string> = [];
  let onScreen: ReadonlyArray<Page> = [];
  let title = "";
  /** While somebody else has the screen nothing on it counts as read. */
  let watched = true;
  /** What the machines were told. In `$EDITOR` somebody is still there, so that changes nothing. */
  let attends = true;
  const attend = (isHere: boolean) => {
    if (isHere === attends) return;
    attends = isHere;
    void client.attend(isHere);
  };
  const steadyMark = createSteadyMark(clock.now);
  /** The page or sheet the keys go to. */
  const place = () => sheets.at(-1) ?? active();
  let stopTick: (() => void) | null = null;
  let tickEvery = 0;

  let lastActive: Page | null = null;
  let visits = 0;
  /** Another number after each change of the page the keys go to. */
  const visitNow = () => {
    if (lastActive !== active()) visits += 1;
    lastActive = active();
    return visits;
  };
  /** Letters are text here. */
  const isTyping = () => {
    const sheet = sheets.at(-1);
    if (sheet) return sheet.line !== null;
    const page = active();
    return page.line?.()?.focused === true || page.shell?.typing() === true;
  };
  const actsOnRow = (event: TerminalEvent) =>
    event.type === "key" &&
    actionFor(app, app.table.all, nameOf(event), active().places(), false)?.action.on !== undefined;
  /** The action that runs right now. A page it opens can be opened by it again. */
  let opening: string | null = null;
  const openedBy = new WeakMap<Page, string>();
  /** What acts on a marked row, or only somewhere, would open something else the next time. */
  const remembered = (action: Action): Action =>
    action.on !== undefined || action.where !== undefined
      ? action
      : {
          ...action,
          run: (given, key) => {
            const before = opening;
            opening = action.id;
            try {
              action.run(given, key);
            } finally {
              opening = before;
            }
          },
        };
  const visitOf = (page: Page | null): Visit | null => {
    if (!page) return null;
    const { key } = page;
    const thread = page.thread?.() ?? null;
    if (thread && key === `thread:${keyOf(thread)}`) return { key, thread, action: null };
    const action = openedBy.get(page);
    return action === undefined ? null : { key, thread, action };
  };
  const trail = createTrail(
    ({ thread }) =>
      thread === null ||
      client.overview
        .get()
        .hosts.some(({ environmentId }) => environmentId === thread.environmentId),
  );
  let uses = 0;
  const here = createHere({
    page: () => active(),
    sheets: () => sheets,
    visit: visitNow,
    uses: () => uses,
    keyOf,
    quietly: (text) => app.whenQuiet(text),
  });
  const active = (): Page => (stack.focus() === "page" ? stack.top()! : list);
  const isIdle = (event: TerminalEvent) =>
    sheets.length === 0 &&
    event.type === "key" &&
    actionFor(app, app.table.all, nameOf(event), active().places(), false)?.possible !== true &&
    active().event === undefined;

  const configure = () =>
    renderer.configure({
      nerdFont: settings.symbols === "nerd",
      theme: {
        changes: settings.diffColours,
        ...(settings.colours !== "terminal" && { assume: settings.colours }),
      },
    });

  /** News that can wait until the hint line is free. */
  const quiets: Array<string> = [];
  const waitingForFree = new Set<() => void>();
  let wasFree = true;

  const steady = createSteady({
    source: client.overview.get,
    now: clock.now,
    later: (milliseconds) => void clock.later(milliseconds, () => redraw("data")),
  });

  const act = async (
    work: Parameters<App["act"]>[0],
    done: NonNullable<Parameters<App["act"]>[1]> = {},
    /** Takes what a failure says, for a line that is still open. */
    refuse?: (message: string) => void,
  ): Promise<boolean> => {
    // What the last action said is over, and what this one says belongs to the page it began on.
    if (feedback.notice()?.kind === "said") feedback.clear();
    const from = active();
    const visit = visitNow();
    const isHere = here();
    const working = (async () => work())();
    // Most answers come at once. Only what takes longer says so.
    const stopWaiting = clock.later(SLOW_MS, () => {
      void app.busy(done.busy ?? "One moment", working);
    });
    // What is thrown is a mistake of this client. It must not take the program with it.
    const result = await working.catch((): Result => ({ ok: false, message: MISTAKE }));
    stopWaiting();
    if (!result.ok && refuse) {
      refuse(result.message);
      return false;
    }
    if (!result.ok) {
      const elsewhere = active() === from ? null : from.thread?.();
      const about = done.about ?? (elsewhere ? keyOf(elsewhere) : undefined);
      const thread =
        about === undefined ? undefined : steady.get().threads.find(({ key }) => key === about);
      // Meanwhile the row may have left and come back, and the bar with it to another one.
      if (thread && done.about !== undefined && isHere()) list.mark(thread.key);
      const name = thread ? `${shorten(thread.title, NAMED)}: ` : "";
      app.fail(`${name}${result.message}`, () => void act(work, done));
      return false;
    }
    if (done.undo)
      undo.push({
        run: done.undo,
        about: done.about,
        undoes: done.undoes,
        said: done.say ?? null,
        page: pageOf(from),
        visit,
      });
    if (done.say !== undefined && active() === from) app.say(done.say);
    redraw();
    return true;
  };

  const app: App = {
    client,
    clock,
    settings: () => settings,
    change: (patch) => {
      const next: Settings = { ...settings, ...patch };
      const looks =
        next.symbols !== settings.symbols ||
        next.colours !== settings.colours ||
        next.diffColours !== settings.diffColours;
      settings = next;
      if (looks) configure();
      const problem = options.settings.write(settings);
      if (problem !== null) app.fail(problem);
      redraw();
    },
    kept: options.settings.kept,
    overview: steady.get,
    capabilities: () => renderer.capabilities,
    page: active,
    target: () => {
      const ref = active().thread?.();
      return ref ? app.rowOf(ref) : null;
    },
    rowOf: (ref) => {
      const key = keyOf(ref);
      return steady.get().threads.find((row) => row.key === key) ?? null;
    },
    openKey: () => {
      const ref = stack.top()?.thread?.();
      return ref ? keyOf(ref) : null;
    },
    openThread: (ref, { over = false, find } = {}) => {
      app.closeSheets();
      noteWork(app, true);
      const { hosts } = app.overview();
      const from = active().through?.() ?? active().thread?.()?.environmentId;
      const isKnown = hosts.some(({ environmentId }) => environmentId === ref.environmentId);
      if (!isKnown && from !== undefined && from !== ref.environmentId) {
        app.push(createLinkedThread(app, from, ref));
        return;
      }
      const key = keyOf(ref);
      const known = stack.find(`thread:${key}`);
      if (known && known === stack.top() && find === undefined) {
        stack.toPage();
        known.opened?.();
      } else {
        const page = createConversation(app, ref, find ? { find } : {});
        if (over) stack.push(page);
        else stack.replace(page);
      }
      visited = [key, ...visited.filter((each) => each !== key)].slice(0, 50);
      redraw();
    },
    push: (page) => {
      app.closeSheets();
      if (opening !== null) openedBy.set(page, opening);
      stack.push(page);
      redraw();
    },
    back: () => {
      if (!active().back?.()) stack.back();
      redraw();
    },
    toList: () => {
      stack.toList();
      redraw();
    },
    focusPage: () => {
      stack.toPage();
      redraw();
    },
    leave: (page) => {
      stack.leave(page);
      redraw();
    },
    open: (sheet: Sheet) => {
      // Its keys have to be seen, and what was said is about the place before.
      if (feedback.notice()?.kind === "said") feedback.clear();
      // A sheet can open one more, not a third.
      sheets = [...sheets.slice(0, 1), openSheet(sheet)];
      redraw();
    },
    closeSheets: () => {
      const closed = sheets;
      sheets = [];
      for (const { sheet } of closed) sheet.closed?.();
      redraw();
    },
    here,
    isFree: () => sheets.length === 0,
    whenFree: (run) => {
      waitingForFree.add(run);
      return () => waitingForFree.delete(run);
    },
    whenQuiet: (text) => {
      quiets.push(text);
      redraw();
    },
    say: (text) => {
      if (text.includes("^Z")) undo.name(text);
      feedback.show({ text, kind: "said" });
    },
    fail: (text, retry, does = "tries again") =>
      feedback.show({ text, kind: "failed", run: retry ?? null, does }),
    idleFor: () => clock.now() - usedAt,
    calmFor: () =>
      sheets.length > 0 || feedback.notice() !== null || busyWords() !== null
        ? 0
        : clock.now() - Math.max(usedAt, stirredAt),
    arm: (text, run, still) => feedback.show({ text, kind: "armed", run, still }),
    retry: () => {
      const notice = feedback.notice();
      return notice?.kind === "failed" ? notice.run : null;
    },
    busy: async (words, work) => {
      busy = words;
      redraw();
      try {
        return await work;
      } finally {
        if (busy === words) busy = null;
        redraw();
      }
    },
    working: busyWords,
    act: (work, done) => act(work, done),
    enter: async (work, done) => {
      let why: string | null = null;
      await act(work, done, (message) => {
        why = message;
      });
      return why;
    },
    copy: (text, what, amount) => {
      void terminal.copy(text).then((how) => {
        if (how === "failed")
          app.fail("This terminal does not let programs copy. Mark the text with the mouse.");
        else app.say(`${what} copied${amount === undefined ? "" : `, ${amount}`}.`);
      });
    },
    suspend: async (run) => {
      // Whoever looks at another program does not read the thread behind it.
      watched = false;
      show([]);
      try {
        return await terminal.suspend(run);
      } finally {
        watched = true;
        redraw();
      }
    },
    redraw,
    quit: options.quit,
    table: createTable(
      () => app,
      areas({ columns: () => terminal.columns, folder: options.folder }).map((area) => ({
        ...area,
        actions: area.actions.map(remembered),
      })),
    ),
    history: { keys: () => visited },
    trail: {
      possible: (by) => trail.next(by) !== null,
      go: (by) => {
        const visit = trail.step(by);
        if (!visit) return;
        if (visit.thread) app.openThread(visit.thread);
        if (visit.action !== null) app.table.run(visit.action);
        else app.focusPage();
      },
    },
    undo: {
      possible: () => undo.next(active()) !== null,
      push: (run, about) =>
        undo.push({
          run,
          about,
          undoes: undefined,
          said: null,
          page: pageOf(active()),
          visit: visitNow(),
        }),
      run: () => {
        const step = undo.next(active());
        if (!step) return;
        const title = steady.get().threads.find(({ key }) => key === step.about)?.title ?? null;
        const takeBack = () => {
          const isHere = here();
          undo.remove(step);
          void app
            .act(step.run, { say: undoneWords(step, title && shorten(title, NAMED)) })
            .then((done) => {
              if (done && step.about !== undefined && isHere()) list.mark(step.about);
              redraw();
            });
        };
        if (!step.page.isFile || step.visit === visitNow()) {
          takeBack();
          return;
        }
        app.open({
          kind: "choose",
          title: `Take back the last change in ${step.page.title}?`,
          text: `${(step.said ?? "").replace(/\s*\^Z.*$/u, "")} That was before you went somewhere else.`.trimStart(),
          answers: [
            { key: "y", label: "Take it back", run: takeBack },
            { key: "n", label: "Leave it as it is", run: () => {} },
          ],
        });
      },
    },
  };
  const list = createThreadList(app);
  const nothing = createNothing(app);

  const host: RouteHost = {
    app,
    feedback,
    sheet: () => sheets.at(-1) ?? null,
    finish: (open, run) => {
      host.cancel(open);
      run();
    },
    cancel: (open) => {
      sheets = sheets.filter((each) => each !== open);
      open.sheet.closed?.();
      redraw();
    },
    fail: app.fail,
    isOpen: (open) => sheets.includes(open),
    redraw,
    copy: (text) => app.copy(text, "Selection"),
    takeSelection: () => {
      const text = renderer.selection.text();
      if (text !== null) renderer.selection.clear();
      return text;
    },
  };

  /** Pages learn when they come on screen and when they leave it. */
  const show = (pages: ReadonlyArray<Page>) => {
    const next = watched && alerts.isFront() ? pages : [];
    for (const page of onScreen) if (!next.includes(page)) page.hidden?.();
    for (const page of next) if (!onScreen.includes(page)) page.shown?.();
    onScreen = next;
    for (const page of next) page.drawn?.();
  };

  const schedule = (pages: ReadonlyArray<Page>) => {
    const every =
      typeof busy === "function" || pages.some((page) => page.ticking?.()) ? SECOND : MINUTE;
    if (stopTick !== null && tickEvery === every) return;
    stopTick?.();
    tickEvery = every;
    // At the turn of the second or minute, so that two terminals side by side agree.
    stopTick = clock.later(every - (clock.now() % every), () => {
      stopTick = null;
      redraw("data");
    });
  };

  const needing = () => waiting(steady.get());
  const corner = (page: Page): ReadonlyArray<Span> => {
    const own = page.corner?.();
    if (own) return own;
    const ref = page === list ? null : page.thread?.();
    const others = needing().filter((row) => !ref || row.key !== keyOf(ref)).length;
    return others === 0
      ? []
      : [
          inked(`${others} ${others === 1 ? "needs" : "need"} you`, "needs", { bold: true }),
          // In a shell the key would go to the shell.
          ...(page.shell?.typing() === true ? [] : [quiet(" ^G")]),
        ];
  };

  function draw(surface: Surface): void {
    visitNow();
    const { width, height } = surface;
    const count = needing().length;
    const nextTitle = count > 0 ? `(${count}) T3 Code` : "T3 Code";
    if (nextTitle !== title) terminal.setTitle((title = nextTitle));
    const problem = tooSmall(width, height);
    if (problem !== null) {
      surface.text(0, 0, problem);
      return;
    }
    // What a form was about can be gone, such as a machine that another window removed.
    const form = sheets.at(-1);
    if (form?.sheet.kind === "form" && rowsOf(form).length === 0) host.cancel(form);
    else if (form) enterIfDue(form, host);
    const inList = stack.focus() === "list";
    const top = stack.top();
    const wide = top?.place === "wide";
    const full = top?.place === "full" && !inList;
    const before = stack.before();
    trail.at(visitOf(top));
    const bottom = noticeRows(width);
    const layout = layoutOf(width, height + 1 - bottom.length, settings, {
      inList,
      wide,
      full,
      before: before !== null,
    });
    const sheet = sheets.at(-1) ?? null;
    const small = isSmall(height);
    const part = (rect: Rect | null, page: Page, options: { active: boolean; sheet: boolean }) => {
      if (rect === null) return null;
      const draw = () =>
        drawPage(surface.sub(rect), {
          page,
          active: options.active,
          sheet: options.sheet ? sheet : null,
          host,
          small,
          screen: height,
          corner:
            (layout.beside !== null && page === before) || (page === list && layout.main !== null)
              ? []
              : corner(page),
          onCorner: () => app.table.run("app.next"),
          onMachine: () => {
            const lost = app.overview().hosts.some((host) => host.phase !== "connected");
            app.table.run(lost ? "app.goOn" : "connect.open");
          },
          onSettings: page.options?.() ? () => app.table.run("app.options") : undefined,
          busy: options.active ? busyWords() : null,
          ruled: page === list,
          copy: (text) => host.copy(text),
          closeSheets: app.closeSheets,
        });
      return guard.draws(page, page === list || page === nothing, draw) ? page : null;
    };
    // Sheets open over the page, also while the keys are in the list beside it.
    const main = layout.beside ? before! : (top ?? nothing);
    const drawn = [
      part(layout.list, list, { active: inList && sheet === null, sheet: layout.main === null }),
      part(layout.main, main, {
        active: !inList && layout.beside === null,
        sheet: layout.beside === null,
      }),
      layout.beside && top ? part(layout.beside, top, { active: !inList, sheet: true }) : null,
    ].filter((page) => page !== null);
    for (const x of layout.dividers)
      for (let y = 0; y < height - bottom.length; y += 1) surface.text(x, y, "│", { ink: "rule" });
    drawBottom(surface, sheet, bottom);
    if (feedback.notice() !== null || busyWords() !== null) stirredAt = clock.now();
    steadyMark.drawn(place(), takeMark());
    show(drawn);
    const open = top?.thread?.();
    alerts.working(open != null && app.rowOf(open)?.runningSince != null);
    schedule(drawn);
    const isFree = sheets.length === 0;
    if (isFree && !wasFree) for (const run of waitingForFree) queueMicrotask(run);
    wasFree = isFree;
    if (quiets.length > 0 && feedback.notice() === null && sheets.length === 0)
      app.say(quiets.shift()!);
  }

  /** A failure is said in full. When it does not fit in the last row, the page gives up one or two. */
  function noticeRows(width: number): ReadonlyArray<ReadonlyArray<Span>> {
    const notice = feedback.notice();
    if (!notice) return [[]];
    const again =
      notice.kind === "failed" && notice.run !== null
        ? [{ text: "   " }, bold("^R"), quiet(` ${notice.does}`)]
        : [];
    const text = inked(notice.text, notice.kind === "said" ? "text" : "woke");
    if (notice.kind !== "failed") return [[text]];
    return wrap([text, ...again], width - 2)
      .slice(0, 3)
      .map(({ spans }) => spans);
  }

  function drawBottom(
    surface: Surface,
    sheet: OpenSheet | null,
    rows: ReadonlyArray<ReadonlyArray<Span>>,
  ): void {
    const { width, height } = surface;
    const y = height - 1;
    const page = active();
    const typing = isTyping();
    const all = app.table.find(
      typing || sheet?.sheet.kind === "text" ? "app.commands" : "app.keys",
    );
    const right = (() => {
      if (sheet === null && page.shell?.typing() === true)
        return { keys: "", label: "all other keys go to the shell" };
      if (sheet?.sheet.kind === "pick" && sheet.sheet.right && width >= 80)
        return sheet.sheet.right;
      if (sheet?.sheet.kind === "text" || (typing && width < 80)) return null;
      return all
        ? {
            keys: app.table.keyOf(all),
            label: typing ? "all commands" : "all keys",
            run: () => app.table.run(all.id),
          }
        : null;
    })();
    const notice = feedback.notice();
    if (notice) {
      if (notice.kind !== "failed") drawHints(surface, y, [], right);
      const room = width - 2 - (right ? right.keys.length + right.label.length + 4 : 0);
      rows.forEach((spans, index) =>
        surface.text(
          1,
          height - rows.length + index,
          spans,
          undefined,
          notice.kind === "failed" ? width - 2 : room,
        ),
      );
      return;
    }
    const hints = sheet ? sheetHints(sheet, host) : hintsOf(app, page.hints());
    drawHints(surface, y, hints, right);
  }

  const alerts = createAlerts({ terminal, clock, settings: () => settings, overview: steady.get });
  alerts.look();
  const lost = new Set<string>();
  const told = new Set<string>();
  let connectedTo = new Set<string>();
  /** A thread of a machine that was removed here would stay open and say that it loads. */
  const leaveGone = () => {
    const { hosts, freshness } = client.overview.get();
    if (freshness !== "live") return;
    const now = new Set<string>(hosts.map(({ environmentId }) => environmentId));
    const before = connectedTo;
    // Known first, because closing a page can change the overview again.
    connectedTo = now;
    for (const page of stack.pages()) {
      const id = page.thread?.()?.environmentId;
      if (id !== undefined && before.has(id) && !now.has(id)) stack.leave(page);
    }
  };
  leaveGone();
  const offOverview = client.overview.subscribe(() => {
    leaveGone();
    for (const { environmentId, label, phase } of client.overview.get().hosts)
      if (phase === "reconnecting") lost.add(environmentId);
      else if (phase === "connected" && lost.delete(environmentId) && !feedback.notice())
        app.say(`${label} is back.`);
    for (const { environmentId, notice } of client.overview.get().hosts)
      if (notice !== null && !told.has(environmentId)) {
        told.add(environmentId);
        quiets.push(notice);
      }
    alerts.look();
    redraw("data");
  });
  const onEvent = (event: TerminalEvent) => {
    if (event.type === "key" || event.type === "mouse" || event.type === "paste") alerts.used();
    if (
      event.type === "key" ||
      event.type === "paste" ||
      (event.type === "mouse" && event.action !== "move")
    ) {
      usedAt = clock.now();
      uses += 1;
    }
    // Whoever types is here, also when the terminal did not say so. A mouse only passing over it proves nothing.
    if (event.type === "key" || event.type === "paste") attend(true);
    if (event.type === "notification") {
      const row = steady.get().threads.find(({ key }) => key === event.id);
      if (row) app.openThread(row.ref);
    } else if (event.type === "focus") {
      watched = event.focused;
      alerts.focus(watched);
      attend(watched);
      if (!watched) show([]);
    } else if (
      !steadyMark.takes(place(), event, {
        typing: isTyping(),
        acts: () => actsOnRow(event),
        idle: () => isIdle(event),
      })
    ) {
      // The row under the bar went away a moment ago, and this key was meant for it.
    } else if (event.type !== "mouse") {
      const page = active();
      const notice = feedback.notice();
      route(host, event);
      // A result belongs to the place it was said in.
      if (active() !== page && notice?.kind === "said" && feedback.notice() === notice)
        feedback.clear();
    }
    redraw();
  };
  const offEvents = terminal.onEvent((event) => guard.run(() => onEvent(event)));
  configure();
  renderer.setView(draw);

  return {
    ...app,
    stop: () => {
      offOverview();
      offEvents();
      stopTick?.();
      feedback.clear();
      alerts.stop();
      for (let page = stack.top(); page; page = stack.top()) stack.leave(page);
    },
  };
}
