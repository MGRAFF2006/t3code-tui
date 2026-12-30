/** The running program: pages, sheets and results, drawn as one screen. */
import type { Terminal, TerminalEvent } from "../../term/types.ts";
import { takeMark } from "../../ui/blocks/marks.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { OwnRenderer } from "../../ui/renderer.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Rect, Span, Surface } from "../../ui/types.ts";
import type { T3Client, ThreadRef } from "../../client/types.ts";
import { createAlerts } from "../alerts/alerts.ts";
import { areas } from "../areas.ts";
import { createConversation } from "../conversation/page.ts";
import { createLinkedThread } from "../environments/linked-thread.ts";
import { createNothing } from "../threads/nothing.ts";
import { createThreadList } from "../threads/page.ts";
import { waiting } from "../threads/state.ts";
import { createSteady } from "../threads/steady.ts";
import { nameOf } from "../keys.ts";
import { setClock } from "../format.ts";
import { sourceOf } from "../colours.ts";
import { hiddenIn, hide } from "../hiding.ts";
import { createPlain, PLAIN_ROOM, PLAIN_WIDEST, type PlainParts } from "../plain.ts";
import type { Settings, SettingsFile } from "../settings.ts";
import type { App, Clock, OpenOptions, Page, Sheet } from "../types.ts";
import { createActing } from "./acting.ts";
import { createAfterFrame } from "./after-frame.ts";
import { drawBottom, noticeRows } from "./bottom.ts";
import { drawPage } from "./draw.ts";
import { createFeedback } from "./feedback.ts";
import { createGuard, guardedClock, type Note } from "./guard.ts";
import { createHere } from "./here.ts";
import { noteWork } from "../connect/known.ts";
import { besideFits, isSmall, layoutOf, tooSmall } from "./layout.ts";
import { followMachines } from "./machines.ts";
import { route, type RouteHost } from "./route.ts";
import { enterIfDue, openSheet, type OpenSheet, rowsOf } from "./sheets.ts";
import { createStack } from "./stack.ts";
import { createSteadyMark } from "./steady-mark.ts";
import { actionFor, createTable } from "./table.ts";
import { createBeen } from "./been.ts";
import { createUndo, offersUndo } from "./undo.ts";
import { createWorks } from "./works.ts";

const SECOND = 1_000;
const MINUTE = 60_000;
/** In plain mode what is found is said this long after the last letter. */
const WORD_MS = 600;
/** Cells for the name of what came late. */
const LATE = 40;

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
  /** For a mistake nobody else hears of: says so and goes on. */
  readonly broke: (cause: unknown) => void;
}

const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;

export function createApp(options: AppOptions): RunningApp {
  const { terminal, renderer, client } = options;
  const clock = guardedClock(options.clock, (run) => {
    const kept = works.keep(run);
    return () => guard.run(kept);
  });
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
  renderer.aroundMouse((work, event) => {
    // Letting the button go belongs to the press.
    if (/^(?:press|wheel)/u.test(event.action) && sheets.length === 0) uses += 1;
    guard.run(() => works.begin(work));
  });
  let sheets: ReadonlyArray<OpenSheet> = [];
  /** What is on its way, the newest last. Its words stand there until it is done. */
  let running: ReadonlyArray<{ readonly words: string | (() => string) }> = [];
  let usedAt = clock.now();
  /** Another number after each key and click that went to a page. An answer to a sheet belongs to who asked. */
  let uses = 0;
  /** When something was last said or on its way. */
  let stirredAt = clock.now();
  const busyWords = () => {
    const words = running.at(-1)?.words ?? null;
    return typeof words === "function" ? words() : words;
  };
  let visited: ReadonlyArray<string> = [];
  let onScreen: ReadonlyArray<Page> = [];
  let title = "";
  let titleMark: string | null = null;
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
  const been = createBeen(client);
  const here = createHere({
    page: () => active(),
    sheets: () => sheets,
    visit: visitNow,
    uses: () => uses,
    keyOf,
    quietly: (text) => app.whenQuiet(text),
  });
  const works = createWorks(here);
  /** What comes late waits behind a key, in place of standing in front of somebody who went on. */
  const late = (name: string, run: () => void, dropped = () => {}) => {
    frames.whenQuiet(`“${shorten(name, LATE)}” came late.`, { does: "opens it", run, dropped });
    redraw("data");
  };
  const close = () => {
    const closed = sheets;
    sheets = [];
    for (const { sheet } of closed) sheet.closed?.();
    redraw();
  };
  const active = (): Page => (stack.focus() === "list" ? list : stack.front()!);
  const isIdle = (event: TerminalEvent) =>
    sheets.length === 0 &&
    event.type === "key" &&
    actionFor(app, app.table.all, nameOf(event), active().places(), false)?.possible !== true &&
    active().event === undefined;

  let parts: PlainParts = { top: 1, raised: null, box: Infinity };
  /** For plain mode: when the last letter was typed, and whether the last key moved the mark. */
  let wroteAt = -Infinity;
  let moved = false;
  const noteKey = (event: TerminalEvent) => {
    if (!settings.plain || event.type !== "key") return;
    moved = ["up", "down", "pageup", "pagedown"].includes(event.key);
    const isLetter = event.key === "backspace" || (event.text !== null && event.key !== "enter");
    wroteAt = isLetter ? clock.now() : -Infinity;
    if (!isLetter) return;
    clock.later(WORD_MS, () => redraw("data"));
  };
  const plain = createPlain(() => ({
    ...parts,
    key: active().key,
    grows: active().key.startsWith("thread:"),
    isTyping: isTyping(),
    isInWord: isTyping() && clock.now() - wroteAt < WORD_MS,
    isChoosing: moved,
    isNotice: feedback.notice() !== null,
    isShell: sheets.length === 0 && active().shell !== undefined,
  }));
  /** Plain mode has one column, and words need more room than the symbols they stand for. */
  const columns = (whole = terminal.columns) =>
    settings.plain ? Math.min(whole - PLAIN_ROOM, PLAIN_WIDEST) : whole;
  let tried: Partial<Settings> | null = null;
  const configure = () => {
    const look = { ...settings, ...tried };
    setClock(settings.clock);
    renderer.configure({
      nerdFont: settings.symbols === "nerd",
      hide: settings.broadcast ? hiddenIn : null,
      plain: settings.plain ? plain : null,
      theme: {
        changes: settings.diffColours,
        quiet: look.quietText,
        source: sourceOf(look.palette),
        ...(settings.colours !== "terminal" && { assume: settings.colours }),
      },
    });
  };

  const steady = createSteady({
    source: client.overview.get,
    now: clock.now,
    later: (milliseconds) => void clock.later(milliseconds, () => redraw("data")),
  });

  const goTo = (ref: ThreadRef, { over = false, aside = false, find }: OpenOptions): void => {
    close();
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
    if (known && known === stack.front() && find === undefined) {
      stack.toPage();
      known.opened?.();
    } else {
      const page = createConversation(app, ref, {
        ...(find && { find }),
        ...(aside && settings.children === "beside" && { place: "beside" as const }),
      });
      if (over || aside) stack.push(page);
      else stack.replace(page);
    }
    visited = [key, ...visited.filter((each) => each !== key)].slice(0, 50);
    redraw();
  };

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
      if (looks) configure();
      const problem = options.settings.write(settings);
      if (problem !== null) app.fail(problem);
      redraw();
    },
    tryOn: (look) => {
      tried = look;
      configure();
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
    listed: () => list.listed(),
    openThread: (ref, options = {}) => {
      if (!works.may()) {
        const title = app.rowOf(ref)?.title ?? "The thread";
        late(title, () => app.openThread(ref, options));
        return;
      }
      works.step(() => goTo(ref, options));
    },
    push: (page) => {
      if (!works.may()) {
        late(page.title().text, () => app.push(page), page.close);
        return;
      }
      works.step(() => {
        close();
        been.opened(page);
        stack.push(page);
      });
      redraw();
    },
    pushBeside: (key, make) => {
      const top = stack.top();
      const isFree = top === stack.front() || top?.key === key;
      if (top === null || !isFree || !besideFits(columns())) return;
      if (top.key !== key && top.place !== undefined && top.place !== "main") return;
      stack.pushBeside(make());
      redraw();
    },
    toBeside: (key) => {
      if (stack.top()?.key !== key || stack.front() === stack.top()) return false;
      stack.toSide("page");
      redraw();
      return true;
    },
    back: () => {
      works.step(() => {
        if (!active().back?.()) stack.back();
      });
      redraw();
    },
    toList: () => {
      if (works.may()) works.step(stack.toList);
      redraw();
    },
    focusPage: () => {
      works.step(() => void stack.toPage());
      redraw();
    },
    leave: (page) => {
      works.step(() => stack.leave(page));
      redraw();
    },
    open: (sheet: Sheet) => {
      if (!works.may()) {
        const { title } = sheet;
        const name = typeof title === "string" ? title : title.map(({ text }) => text).join("");
        late(name.trim(), () => app.open(sheet), sheet.closed);
        return;
      }
      // Its keys have to be seen, and what was said is about the place before.
      if (feedback.notice()?.kind === "said") feedback.clear();
      // A sheet can open one more, not a third.
      works.step(() => {
        sheets = [...sheets.slice(0, 1), openSheet(sheet)];
      });
      redraw();
    },
    closeSheet: (sheet: Sheet) => {
      const others = sheets.filter((each) => each.sheet !== sheet);
      if (others.length === sheets.length) return;
      works.step(() => {
        sheets = others;
      });
      sheet.closed?.();
      redraw();
    },
    closeSheets: () => {
      if (works.may()) works.step(close);
    },
    anyway: works.anyway,
    here,
    isFree: () => sheets.length === 0,
    whenFree: (run) => frames.whenFree(run),
    whenQuiet: (text) => {
      frames.whenQuiet(text);
      redraw();
    },
    mark: (words) => {
      titleMark = words;
      redraw();
    },
    say: (text) => {
      if (offersUndo(text)) undo.name(text);
      feedback.show({ text, kind: "said" });
    },
    unsay: (text) => {
      if (!feedback.says(text)) return;
      feedback.clear();
      redraw();
    },
    fail: (text, retry, does = "tries again") =>
      feedback.show({ text, kind: "failed", run: retry ?? null, does }),
    idleFor: () => clock.now() - usedAt,
    calmFor: () =>
      sheets.length > 0 || feedback.notice() !== null || busyWords() !== null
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
      areas({ columns: () => columns(), folder: options.folder }).map((area) => ({
        ...area,
        actions: area.actions.map(been.remembered),
      })),
    ),
    history: { keys: () => visited },
    trail: {
      possible: (by) => been.next(by) !== null,
      go: (by) => {
        const visit = been.step(by);
        if (!visit) return;
        if (visit.thread) app.openThread(visit.thread);
        if (visit.action !== null) app.table.run(visit.action);
        else app.focusPage();
      },
    },
    undo: {
      possible: () => undo.next(active()) !== null,
      push: (run, about, undone) => acting.push(run, about, undone),
      run: () => acting.takeBack(),
    },
  };
  const list = createThreadList(app);
  const nothing = createNothing(app);
  const acting = createActing({ app, undo, feedback, visitNow, mark: (key) => list.mark(key) });

  const frames = createAfterFrame({
    isFree: app.isFree,
    isSaying: () => feedback.notice() !== null,
    say: (text, offer) => (offer ? feedback.show({ text, kind: "said", ...offer }) : app.say(text)),
    page: active,
    run: (event) => {
      const page = active();
      const notice = feedback.notice();
      route(host, event);
      const isDone = event.type === "key" && event.key === "enter";
      // A result belongs to the place it was said in, and goes with the next thing that is done.
      if ((active() !== page || isDone) && notice?.kind === "said" && feedback.notice() === notice)
        feedback.clear();
    },
  });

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
      typeof running.at(-1)?.words === "function" || pages.some((page) => page.ticking?.())
        ? SECOND
        : MINUTE;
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
      ? whole.sub({ x: 0, y: 0, width: columns(whole.width), height: whole.height })
      : whole;
    const { width, height } = surface;
    const count = needing().length;
    const nextTitle = `${titleMark === null ? "" : `${titleMark} `}${count > 0 ? `(${count}) ` : ""}T3 Code`;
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
    const front = stack.front();
    // What came by itself hides again where there is no room for both.
    const top = besideFits(width) ? stack.top() : front;
    const wide = top?.place === "wide" || (top?.place === "beside" && besideFits(width));
    const full = top?.place === "full" && !inList;
    const before = top === stack.top() ? stack.before() : null;
    been.at(front);
    const bottom = noticeRows(feedback.notice(), width);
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
        isList: page === list,
        wide: settings.textWidth === "all",
        copy: (text) => host.copy(text),
        closeSheets: app.closeSheets,
        onParts: (next) => {
          parts = next;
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
          if (event.action === "press" && sheets.length === 0) stack.toSide(side);
          return false;
        });
    for (const x of layout.dividers)
      for (let y = 0; y < height - bottom.length; y += 1) surface.text(x, y, "│", { ink: "rule" });
    drawBottom(surface, {
      app,
      sheet,
      host,
      typing: isTyping(),
      notice: feedback.notice(),
      rows: bottom,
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
    say: (text) => {
      if (!feedback.notice()) app.say(text);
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
    const open = sheets.at(-1);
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
      if (event.type !== "mouse" && sheets.length === 0) uses += 1;
    }
    // Whoever types is here, also when the terminal did not say so. A mouse only passing over it proves nothing.
    if (event.type === "key" || event.type === "paste") attend(true);
    noteKey(event);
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
  configure();
  renderer.setView(draw);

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
