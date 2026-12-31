/** The running program: pages, sheets and results, drawn as one screen. */
import type { Terminal, TerminalEvent } from "../../term/types.ts";
import { takeMark } from "../../ui/blocks/marks.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { OwnRenderer } from "../../ui/renderer.ts";
import type { Rect, Span, Surface } from "../../ui/types.ts";
import type { T3Client } from "../../client/types.ts";
import { calledBack } from "../../origin.ts";
import { createAlerts } from "../alerts/alerts.ts";
import { areas } from "../areas.ts";
import { createNothing } from "../threads/nothing.ts";
import { createThreadList } from "../threads/page.ts";
import { waiting } from "../threads/state.ts";
import { createSteady } from "../threads/steady.ts";
import { nameOf, types } from "../keys.ts";
import { hide } from "../hiding.ts";
import type { Settings, SettingsFile } from "../settings.ts";
import type { Action, App, Clock, Page } from "../types.ts";
import { createActing } from "./acting.ts";
import { createAfterFrame } from "./after-frame.ts";
import { drawBottom, noticeRows } from "./bottom.ts";
import { drawPage } from "./draw.ts";
import { createFeedback } from "./feedback.ts";
import { createGuard, guardedClock, type Note } from "./guard.ts";
import { createLook } from "./look.ts";
import { besideFits, isSmall, layoutOf, listWidth, tooSmall } from "./layout.ts";
import { followMachines } from "./machines.ts";
import { createMoving, keyOf } from "./moving.ts";
import { route, type RouteHost } from "./route.ts";
import { createOpened } from "./opened.ts";
import { createWords } from "./words.ts";
import { enterIfDue, rowsOf } from "./sheets.ts";
import { createSteadyMark } from "./steady-mark.ts";
import { actionFor, createTable } from "./table.ts";
import { createUndo, offersUndo } from "./undo.ts";
import { NAME } from "../../name.ts";

const SECOND = 1_000;
const MINUTE = 60_000;

/** Rows from another machine can take longer. Whoever types on after that takes the Enter back. */
const ENTER_MS = 1_000;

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
  /** Something opens and nobody said whether it may (works.ts). */
  readonly unsaid?: (how: "called back" | "lost") => void;
}

export interface RunningApp extends App {
  readonly stop: () => void;
  /** For a mistake nobody else hears of: says so and goes on. */
  readonly broke: (cause: unknown) => void;
}

export function createApp(options: AppOptions): RunningApp {
  const { terminal, renderer, client } = options;
  const clock = guardedClock(options.clock, (run) => () => calledBack(() => guard.run(run)));
  let settings = options.settings.read();
  const undo = createUndo();
  let isUnsaid = false;
  /** The width of the list while its border is held with the mouse. */
  let dragged: number | null = null;
  const moving = createMoving({
    client,
    app: () => app,
    list: () => list,
    along: (key) => list.along(key),
    settings: () => settings,
    columns: () => look.columns(),
    redraw: (reason) => redraw(reason),
    whenQuiet: (text, offer) => frames.whenQuiet(text, offer),
    // It opens all the same, and the file for mistakes says where, once.
    unsaid:
      options.unsaid ??
      ((how) => {
        if (isUnsaid) return;
        isUnsaid = true;
        options.note?.(new Error(`Something opens that was ${how} (src/origin.ts).`));
      }),
    hush: () => {
      if (feedback.notice()?.kind === "said") feedback.clear();
    },
  });
  const { stack, been, works, active, sheets, visitNow } = moving;
  const redraw = (reason: "input" | "data" = "input") => renderer.request(reason);
  const feedback = createFeedback(clock, redraw);
  const guard = createGuard({
    note: options.note,
    fail: (text) => feedback.show({ text, kind: "failed", run: null }),
    leave: (page) => stack.leave(page),
  });
  renderer.aroundMouse((work, event) => {
    // Letting the button go belongs to the press.
    if (/^(?:press|wheel)/u.test(event.action)) {
      // The key before a click was meant for what was marked then.
      guard.run(() => works.begin(() => words.settle()));
      moving.used();
    }
    guard.run(() => works.begin(work));
    if (event.action === "release" && renderer.selection.text())
      app.say("^C copies what is marked.");
  });
  /** Why the last action could not run, while that stands there. */
  let refusal: { readonly action: Action; readonly why: string } | null = null;
  /** What is on its way, the newest last. Its words stand there until it is done. */
  let running: ReadonlyArray<{ readonly words: string | (() => string) }> = [];
  let usedAt = clock.now();
  /** When something was last said or on its way. */
  let stirredAt = clock.now();
  const busyWords = () => {
    const words = running.at(-1)?.words ?? null;
    return typeof words === "function" ? words() : words;
  };
  let onScreen: ReadonlyArray<Page> = [];
  let title = "";
  let titleMark: string | null = null;
  /** While somebody else has the screen nothing on it counts as read. */
  let watched = true;
  let wasFront = true;
  /** What the machines were told. In `$EDITOR` somebody is still there, so that changes nothing. */
  let attends = true;
  const attend = (isHere: boolean) => {
    if (isHere === attends) return;
    attends = isHere;
    void client.attend(isHere);
  };
  const steadyMark = createSteadyMark(clock.now);
  /** The page or sheet the keys go to. */
  const place = () => sheets().at(-1) ?? active();
  let stopTick: (() => void) | null = null;
  let tickEvery = 0;

  /** Letters are text here. */
  const isTyping = () => {
    const sheet = sheets().at(-1);
    if (sheet) return sheet.line !== null;
    const page = active();
    return page.line?.()?.focused === true || page.shell?.typing() === true;
  };
  const actsOnRow = (event: TerminalEvent) =>
    event.type === "key" &&
    actionFor(app, app.table.all, nameOf(event), active().places(), false)?.action.on !== undefined;
  const isIdle = (event: TerminalEvent) =>
    sheets().length === 0 &&
    event.type === "key" &&
    actionFor(app, app.table.all, nameOf(event), active().places(), false)?.possible !== true &&
    active().event === undefined;

  const look = createLook({
    renderer,
    clock,
    settings: () => settings,
    columns: () => terminal.columns,
    redraw,
    page: active,
    isTyping,
    isFree: () => sheets().length === 0,
    isSaying: () => feedback.notice() !== null,
  });

  const steady = createSteady({
    source: client.overview.get,
    now: clock.now,
    later: (milliseconds) => void clock.later(milliseconds, () => redraw("data")),
  });

  const app: App = {
    client,
    clock,
    settings: () => settings,
    change: (patch) => {
      const next: Settings = { ...settings, ...patch };
      const looks =
        next.symbols !== settings.symbols ||
        next.clock !== settings.clock ||
        next.palette !== settings.palette ||
        next.quietText !== settings.quietText ||
        next.broadcast !== settings.broadcast ||
        next.plain !== settings.plain ||
        next.colours !== settings.colours ||
        next.diffColours !== settings.diffColours;
      settings = next;
      if (looks) look.configure();
      const problem = options.settings.write(settings);
      if (problem !== null) app.fail(problem);
      redraw();
    },
    tryOn: (wanted) => {
      look.tryOn(wanted);
      redraw();
    },
    kept: options.settings.kept,
    overview: steady.get,
    capabilities: () => renderer.capabilities,
    page: active,
    beside: () => {
      const front = stack.front();
      return stack.focus() === "list" && front !== null && onScreen.includes(front) ? front : null;
    },
    target: () => {
      const ref = active().thread?.();
      return ref ? app.rowOf(ref) : null;
    },
    rowOf: (ref) => {
      const key = keyOf(ref);
      return steady.get().threads.find((row) => row.key === key) ?? null;
    },
    markInList: (ref) => {
      list.mark(keyOf(ref));
      redraw("data");
    },
    listed: () => list.listed(),
    ...moving.ways,
    whenFree: (run) => frames.whenFree(run),
    whenQuiet: (text) => {
      frames.whenQuiet(text);
      redraw();
    },
    mark: (words) => {
      titleMark = words;
      redraw();
    },
    say: (text, stays = false) => {
      if (offersUndo(text)) undo.name(text);
      feedback.show({ text, kind: "said", stays });
    },
    unsay: (text) => {
      if (!feedback.says(text)) return;
      feedback.clear();
      redraw();
    },
    refuse: (action, why) => {
      app.fail(why);
      refusal = { action, why };
    },
    fail: (text, retry, does = "tries again") =>
      feedback.show({ text, kind: "failed", run: retry ?? null, does }),
    idleFor: () => clock.now() - usedAt,
    calmFor: () =>
      sheets().length > 0 || feedback.notice() !== null || busyWords() !== null
        ? 0
        : clock.now() - Math.max(usedAt, stirredAt),
    arm: (text, run, still, key = "ctrl+c") =>
      feedback.show({ text, kind: "armed", run, still, key }),
    retry: () => {
      const notice = feedback.notice();
      return notice?.kind === "failed" ? notice.run : null;
    },
    busy: async (words, work) => {
      const mine = { words };
      running = [...running, mine];
      redraw();
      try {
        return await work;
      } finally {
        running = running.filter((each) => each !== mine);
        redraw();
      }
    },
    working: busyWords,
    act: (work, done) => acting.act(work, done),
    enter: (work, done) => acting.enter(work, done),
    copy: (text, what, amount) => {
      void terminal.copy(text).then((how) => {
        if (how === "failed")
          app.fail("This terminal does not let programs copy. Mark the text with the mouse.");
        else {
          const isHidden = settings.broadcast && hide(text) !== text;
          const more = isHidden ? " With the parts that are hidden here." : "";
          app.say(`${what} copied${amount === undefined ? "" : `, ${amount}`}.${more}`);
        }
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
      areas({ columns: () => look.columns(), folder: options.folder }).map((area) => ({
        ...area,
        actions: area.actions.map(been.remembered),
      })),
    ),
    undo: {
      possible: () => undo.next(active()) !== null,
      push: (run, about, undone) => acting.push(run, about, undone),
      run: () => acting.takeBack(),
    },
  };
  const list = createThreadList(app);
  const nothing = createNothing(app, () => list.enters());
  const acting = createActing({ app, undo, feedback, visitNow, mark: (key) => list.mark(key) });

  const frames = createAfterFrame({
    isFree: app.isFree,
    isEntering: () => {
      const entering = sheets().at(-1)?.enterFor ?? null;
      return entering !== null && clock.now() < entering.until;
    },
    isSaying: () => feedback.notice() !== null,
    say: (text, offer) => (offer ? feedback.show({ text, kind: "said", ...offer }) : app.say(text)),
    page: active,
    run: (event) => {
      const page = active();
      const notice = feedback.notice();
      const isWriting = page.line?.()?.focused === true;
      // It can have waited for a frame.
      works.begin(() => route(host, event));
      // A result covers the hints, so it goes with the next key. What it offers stays, except when something is done.
      // Whoever writes has not read yet what came meanwhile.
      const isDone =
        event.type === "key" &&
        (event.key === "enter" || (notice?.run === null && !(isWriting && types(event))));
      if ((active() !== page || isDone) && notice?.kind === "said" && feedback.notice() === notice)
        feedback.clear();
    },
  });

  const words = createWords({
    app,
    feedback,
    redraw,
    // What a key began is known by it, also when it waited.
    clock: {
      ...clock,
      later: (ms, run) => clock.later(ms, () => guard.run(() => works.begin(run))),
    },
  });
  const host: RouteHost = {
    app,
    patience: () => {
      clock.later(ENTER_MS, redraw);
      return clock.now() + ENTER_MS;
    },
    feedback,
    words,
    opened: createOpened({
      app,
      clock,
      line: () => {
        const page = active();
        const line = host.sheet() === null ? page.line?.() : null;
        return line?.focused && line.sends ? { owner: page, sends: line.sends } : null;
      },
    }),
    sheet: () => sheets().at(-1) ?? null,
    finish: (open, run) => {
      host.cancel(open);
      run();
    },
    cancel: moving.cancel,
    fail: app.fail,
    isOpen: (open) => sheets().includes(open),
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
    const isFront = watched && alerts.isFront();
    if (isFront !== wasFront) {
      wasFront = isFront;
      void client.watched(isFront);
    }
    const next = isFront ? pages : [];
    for (const page of onScreen) if (!next.includes(page)) page.hidden?.();
    for (const page of next) if (!onScreen.includes(page)) page.shown?.();
    onScreen = next;
    for (const page of next) page.drawn?.();
  };

  const schedule = (pages: ReadonlyArray<Page>) => {
    // Nobody reads seconds in a window they do not see. What the threads do is still drawn as it comes.
    const isCounting =
      wasFront &&
      (typeof running.at(-1)?.words === "function" || pages.some((page) => page.ticking?.()));
    const every = isCounting ? SECOND : MINUTE;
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
    const calls = calling(page);
    if (!settings.broadcast) return calls;
    return [quiet("hidden"), ...(calls.length > 0 ? [quiet("   ")] : []), ...calls];
  };
  const calling = (page: Page): ReadonlyArray<Span> => {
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

  function draw(whole: Surface): void {
    visitNow();
    const surface = settings.plain
      ? whole.sub({ x: 0, y: 0, width: look.columns(whole.width), height: whole.height })
      : whole;
    const { width, height } = surface;
    const count = needing().length;
    const nextTitle = `${titleMark === null ? "" : `${titleMark} `}${count > 0 ? `(${count}) ` : ""}${NAME}`;
    if (nextTitle !== title) terminal.setTitle((title = nextTitle));
    const problem = tooSmall(width, height);
    if (problem !== null) {
      surface.text(0, 0, problem);
      return;
    }
    // What a form was about can be gone, such as a machine that another window removed.
    const form = sheets().at(-1);
    if (form?.sheet.kind === "form" && rowsOf(form).length === 0) host.cancel(form);
    else if (form) enterIfDue(form);
    const inList = stack.focus() === "list";
    const front = stack.front();
    // What came by itself hides again where there is no room for both.
    const top = besideFits(width) ? stack.top() : front;
    const wide = top?.place === "wide" || (top?.place === "beside" && besideFits(width));
    const full = top?.place === "full" && !inList;
    const before = top === stack.top() ? stack.before() : null;
    been.at(front);
    if (refusal !== null) {
      const isShown = feedback.says(refusal.why);
      if (isShown && app.table.possible(refusal.action) !== refusal.why) feedback.clear();
      if (feedback.notice() === null || !isShown) refusal = null;
    }
    const bottom = noticeRows(feedback.notice(), width);
    const sized = dragged === null ? settings : { ...settings, listWidth: dragged };
    const layout = layoutOf(width, height + 1 - bottom.length, sized, {
      inList,
      wide,
      full,
      before: before !== null,
    });
    const sheet = sheets().at(-1) ?? null;
    const small = isSmall(height);
    const part = (rect: Rect | null, page: Page, options: { active: boolean; sheet: boolean }) => {
      if (rect === null) return null;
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
          app.table.run(lost ? "app.goOn" : "connect.machine");
        },
        onSettings: page.options?.() ? () => app.table.run("app.options") : undefined,
        busy: options.active ? busyWords() : null,
        isList: page === list,
        wide: settings.textWidth === "all",
        copy: (text) => host.copy(text),
        closeSheets: app.closeSheets,
        onParts: (next) => {
          look.drawn(next);
        },
      });
      return page;
    };
    const guarded = (...what: Parameters<typeof part>): Page | null => {
      let drawn: Page | null = null;
      const [, page] = what;
      guard.draws(page, page === list || page === nothing, () => {
        drawn = part(...what);
      });
      return drawn;
    };
    // Sheets open over the page, also while the keys are in the list beside it.
    const main = layout.beside ? before! : (top ?? nothing);
    const drawn = [
      guarded(layout.list, list, { active: inList && sheet === null, sheet: layout.main === null }),
      guarded(layout.main, main, {
        active: !inList && main === front,
        sheet: layout.beside === null || main === front,
      }),
      layout.beside && top
        ? guarded(layout.beside, top, { active: !inList && top === front, sheet: top === front })
        : null,
    ].filter((page) => page !== null);
    if (layout.main && layout.beside)
      for (const [rect, side] of [
        [layout.main, "before"],
        [layout.beside, "page"],
      ] as const)
        surface.hit(rect, (event) => {
          // A click gives the keys to the side it is in, and then does there what it does.
          if (event.action === "press" && sheets().length === 0) stack.toSide(side);
          return false;
        });
    for (const x of layout.dividers)
      for (let y = 0; y < height - bottom.length; y += 1)
        surface.text(x, y, "│", { ink: dragged === null ? "rule" : "accent" });
    const border = layout.beside === null && layout.main !== null ? layout.dividers[0] : undefined;
    if (border !== undefined)
      surface.hit({ x: border, y: 0, width: 1, height: height - bottom.length }, (event) => {
        if (event.action === "press") return event.button === "left";
        if (event.action === "drag") dragged = listWidth(width, border + event.x);
        else if (event.action === "release" && dragged !== null) {
          // It is written once, not for every column on the way.
          app.change({ listWidth: dragged });
          dragged = null;
        }
        redraw();
        return true;
      });
    drawBottom(surface, {
      app,
      sheet,
      host,
      typing: isTyping(),
      notice: feedback.notice(),
      rows: bottom,
      waiting: words.waiting(),
    });
    if (feedback.notice() !== null || busyWords() !== null) stirredAt = clock.now();
    steadyMark.drawn(place(), takeMark());
    show(drawn);
    const open = top?.thread?.();
    alerts.working(open != null && app.rowOf(open)?.runningSince != null);
    schedule(drawn);
    frames.drawn();
  }

  const alerts = createAlerts({ terminal, clock, settings: () => settings, overview: steady.get });
  alerts.look();
  const offMachines = followMachines({
    client,
    pages: stack.pages,
    leave: stack.leave,
    back: (label) => {
      const now = feedback.notice();
      const text = `${label} is back.`;
      if (!now) app.say(text);
      // What failed only because it was away can be tried again now.
      else if (now.kind === "failed" && now.text.includes(`${label} is not connected`))
        feedback.show({ text, kind: "said", run: now.run, does: now.does });
    },
    whenQuiet: (text) => frames.whenQuiet(text),
    changed: () => {
      alerts.look();
      redraw("data");
    },
  });
  /** Tells a sheet when another of its rows is marked, once for each. */
  let lastMarked: string | null = null;
  const noteMarked = () => {
    const open = sheets().at(-1);
    if (open?.sheet.kind !== "pick" || !open.sheet.marked) {
      lastMarked = null;
      return;
    }
    const key = rowsOf(open)[open.pick.mark ?? 0]?.key;
    if (key === undefined || key === lastMarked) return;
    lastMarked = key;
    open.sheet.marked(key);
  };
  const onEvent = (event: TerminalEvent) => {
    if (event.type === "key" || event.type === "mouse" || event.type === "paste") alerts.used();
    if (
      event.type === "key" ||
      event.type === "paste" ||
      (event.type === "mouse" && event.action !== "move")
    ) {
      usedAt = clock.now();
      if (event.type !== "mouse") moving.used();
    }
    // Whoever types is here, also when the terminal did not say so. A mouse only passing over it proves nothing.
    if (event.type === "key" || event.type === "paste") attend(true);
    look.noteKey(event);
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
    } else if (event.type !== "mouse") frames.take(event);
    noteMarked();
    redraw();
  };
  const offEvents = terminal.onEvent((event) => guard.run(() => works.begin(() => onEvent(event))));
  look.configure();
  // A timer or news can have asked for the frame.
  renderer.setView((surface) => calledBack(() => draw(surface)));

  return {
    ...app,
    broke: guard.broke,
    stop: () => {
      offMachines();
      offEvents();
      stopTick?.();
      feedback.clear();
      alerts.stop();
      for (let page = stack.top(); page; page = stack.top()) stack.leave(page);
    },
  };
}
