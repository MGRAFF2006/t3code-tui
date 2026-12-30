import { createEncoder } from "../term/encoder.ts";
import type { Capabilities, FrameEncoder, MouseEvent, Terminal } from "../term/types.ts";
import { adapt, type Forced, forcedFrom, type ThemeOptions } from "./adapt.ts";
import { Images } from "./image/images.ts";
import { createLook, difference, type Look } from "./screen/difference.ts";
import { Grid } from "./screen/grid.ts";
import { type Hide, hideCells } from "./screen/hide.ts";
import { exactGeneration } from "./screen/style.ts";
import { drawPlain, type Plain } from "./screen/plain.ts";
import { MouseRouter } from "./screen/mouse.ts";
import { contains, Selection } from "./screen/selection.ts";
import { createFrame, type Frame, GridSurface } from "./screen/surface.ts";
import { createTheme } from "./theme.ts";
import type { Renderer, Surface } from "./types.ts";

/** Time as the renderer needs it, so that tests decide when it passes. */
export interface Clock {
  now(): number;
  /** Runs once the current work is done, before anything else. */
  soon(run: () => void): void;
  later(milliseconds: number, run: () => void): () => void;
}

const REAL_CLOCK: Clock = {
  now: () => performance.now(),
  soon: queueMicrotask,
  later: (milliseconds, run) => {
    // oxlint-disable-next-line effecttsgo/global-timers -- the drawing loop runs outside of any Effect runtime
    const timer = setTimeout(run, milliseconds);
    return () => clearTimeout(timer);
  },
};

/** Milliseconds between steps while a selection scrolls. */
const SCROLL_INTERVAL = 50;

export interface RendererOptions {
  readonly theme?: ThemeOptions;
  readonly nerdFont?: boolean;
  /** Pretends that the terminal can do less or more. By default what the environment says, see adapt.ts. */
  readonly force?: Forced;
  /** Milliseconds between frames that only show new data. */
  readonly dataInterval?: number;
  readonly clock?: Clock;
  /** The person has selected text with the mouse and let go. */
  readonly onSelect?: (text: string) => void;
}

export interface OwnRenderer extends Renderer {
  /** The cells on screen, for tests and selection. */
  readonly screen: Grid;
  /** What is drawn for: the terminal's capabilities after theme and `force`. */
  readonly capabilities: Capabilities;
  /** Who hears of an error that a click caused. Without anybody it is thrown on. */
  onMistake(listener: (cause: unknown) => void): void;
  configure(options: {
    readonly theme?: ThemeOptions;
    readonly nerdFont?: boolean;
    /** Which cells the terminal shows as dots. A selection still copies what is really there. null: none, at no cost. */
    readonly hide?: Hide | null;
    /** Turns every frame into plain text before the terminal gets it, for screen readers. `hide` works on that text then. */
    readonly plain?: Plain | null;
  }): void;
}

export function createRenderer(terminal: Terminal, options: RendererOptions = {}): OwnRenderer {
  const clock = options.clock ?? REAL_CLOCK;
  const interval = options.dataInterval ?? 1000 / 30;
  const mouse = new MouseRouter();
  const images = new Images();
  let { theme = {}, nerdFont = false } = options;
  const force = options.force ?? forcedFrom(process.env);
  let capabilities = terminal.capabilities;
  let encode: FrameEncoder = terminal.encode;
  let look: Look = makeLook();
  let view: ((surface: Surface) => void) | null = null;
  let front = new Grid(terminal.columns, terminal.rows);
  let spare = new Grid(terminal.columns, terminal.rows);
  let hide: Hide | null = null;
  let plain: Plain | null = null;
  /** With `hide` or `plain`: what the terminal shows, and room for the next. `front` keeps what is really there. */
  let instead: { readonly shown: Grid; readonly next: Grid } | null = null;
  /** The terminal shows something else than `front`. */
  let unknown = true;
  let cursor: Frame["cursor"] = null;
  let frame = createFrame(front);
  let selection: Selection | null = null;
  /** The button went down on text and has not moved yet: a click, or the beginning of a selection. */
  let pressed: MouseEvent | null = null;
  let cancelScroll: (() => void) | null = null;
  let soon = false;
  let cancelTimer: (() => void) | null = null;
  let lastFrame = Number.NEGATIVE_INFINITY;
  /** The terminal has not taken the last frame. Nothing is drawn until it has, then only the newest state. */
  let behind = false;
  let missed = false;
  let stopped = false;

  function makeLook(): Look {
    const adapted = adapt(terminal.capabilities, theme, force);
    ({ capabilities } = adapted);
    encode = terminal.encode;
    if (force.colors !== undefined) {
      const own = createEncoder(
        () => adapted.capabilities,
        (sequence) => sequence,
        () => {},
      );
      encode = { ...own, image: terminal.encode.image };
    }
    const styles = createTheme(
      capabilities,
      adapted.painted,
      theme.changes,
      theme.quiet,
      theme.source,
    );
    return createLook(encode, styles, capabilities, adapted.painted);
  }

  function paint(on: (surface: Surface) => void): void {
    spare.clear();
    frame = createFrame(spare, nerdFont, (png) => images.canShow(png, capabilities));
    on(GridSurface.whole(frame));
  }

  function draw(): void {
    cancelTimer?.();
    cancelTimer = null;
    if (stopped || view === null) return;
    if (behind) {
      missed = true;
      return;
    }
    if (spare.width !== terminal.columns || spare.height !== terminal.rows) {
      front = new Grid(terminal.columns, terminal.rows);
      spare = new Grid(terminal.columns, terminal.rows);
      unknown = true;
    }
    lastFrame = clock.now();
    const generation = exactGeneration;
    paint(view);
    if (generation !== exactGeneration) {
      look = makeLook();
      unknown = true;
      paint(view);
    }
    if (selection?.apply(spare, frame.rows, frame.selectable) === false) dropSelection();
    let place = frame.cursor;
    if (hide !== null || plain !== null) {
      const { width, height } = spare;
      if (instead?.shown.width !== width || instead.shown.height !== height)
        instead = { shown: new Grid(width, height), next: new Grid(width, height) };
      if (plain !== null) place = drawPlain(spare, place, instead.next, plain);
      if (hide !== null) hideCells(plain === null ? spare : instead.next, instead.next, hide);
    }
    const { shown, next } = instead ?? { shown: front, next: spare };
    const known = unknown ? null : shown;
    const changes =
      difference(known, next, look) +
      images.update(plain === null ? frame.images : [], known, next, capabilities, encode);
    const moved =
      cursor?.x !== place?.x || cursor?.y !== place?.y || cursor?.shape !== place?.shape;
    if (changes === "" && !moved) {
      // What is hidden changed without a trace on the screen. A selection copies it as it is now.
      if (instead !== null) [front, spare] = [spare, front];
      return;
    }
    if (!terminal.writeFrame(changes, place)) {
      images.undo();
      behind = true;
      missed = true;
      return;
    }
    [front, spare] = [spare, front];
    if (instead !== null) instead = { shown: next, next: shown };
    cursor = place;
    unknown = false;
  }

  function request(reason: "input" | "data"): void {
    if (stopped || soon) return;
    if (behind) {
      missed = true;
      return;
    }
    if (reason === "input") {
      soon = true;
      clock.soon(() => {
        soon = false;
        draw();
      });
      return;
    }
    cancelTimer ??= clock.later(Math.max(0, lastFrame + interval - clock.now()), draw);
  }

  function redraw(): void {
    look = makeLook();
    unknown = true;
    request("input");
  }

  let mistake: ((cause: unknown) => void) | null = null;
  const guarded = (work: () => void) => {
    try {
      work();
    } catch (cause) {
      if (mistake === null) throw cause;
      mistake(cause);
    }
  };

  function dropSelection(): void {
    selection = null;
    cancelScroll?.();
    cancelScroll = null;
  }

  /** While the button is held beyond the edge the text scrolls, through whoever listens to the wheel there. */
  function scrollOn(): void {
    cancelScroll = null;
    const by = selection?.scrolls(front.height) ?? 0;
    if (by === 0 || pressed === null) return;
    const action = by < 0 ? "wheel-up" : "wheel-down";
    const wheel: MouseEvent = { ...pressed, action, button: null };
    guarded(() => mouse.send(wheel, frame.hits));
    request("input");
    cancelScroll = clock.later(SCROLL_INTERVAL, scrollOn);
  }

  function select(event: MouseEvent, areaIndex: number): Selection {
    return new Selection(front, frame.rows, frame.selectable, areaIndex, event);
  }

  function onMouse(event: MouseEvent): void {
    const areaOf = ({ x, y }: MouseEvent) =>
      frame.selectable.findLastIndex((area) => contains(area, x, y));
    if (event.action === "press") {
      if (selection !== null) {
        dropSelection();
        request("input");
      }
      pressed = event.button === "left" && areaOf(event) >= 0 ? event : null;
      if (pressed === null) mouse.send(event, frame.hits);
      else if (event.clicks > 1) {
        selection = select(event, areaOf(event));
        request("input");
      }
      return;
    }
    if (pressed === null || (event.action !== "drag" && event.action !== "release")) {
      mouse.send(event, frame.hits);
      return;
    }
    if (event.action === "drag") {
      if (selection === null && (event.x !== pressed.x || event.y !== pressed.y)) {
        const areaIndex = areaOf(pressed);
        if (areaIndex >= 0) selection = select(pressed, areaIndex);
      }
      if (selection === null) return;
      selection.drag(event.x, event.y);
      if (selection.scrolls(front.height) !== 0 && cancelScroll === null) scrollOn();
      request("input");
      return;
    }
    cancelScroll?.();
    cancelScroll = null;
    if (selection === null) {
      mouse.send(pressed, frame.hits);
      mouse.send(event, frame.hits);
    } else {
      selection.release();
      const text = selection.text();
      if (text === "") {
        dropSelection();
        request("input");
      } else options.onSelect?.(text);
    }
    pressed = null;
  }

  const offEvent = terminal.onEvent((event) => {
    if (event.type === "mouse") guarded(() => onMouse(event));
    else if (event.type === "resize") redraw();
    else if (event.type === "changed") {
      images.forget();
      redraw();
    }
  });
  const offDrain = terminal.onDrain(() => {
    behind = false;
    if (!missed) return;
    missed = false;
    request("input");
  });

  return {
    get screen() {
      return front;
    },
    get capabilities() {
      return capabilities;
    },
    request,
    onMistake(listener) {
      mistake = listener;
    },
    setView(next) {
      view = next;
      request("input");
    },
    configure(next) {
      if (next.theme !== undefined) theme = next.theme;
      if (next.nerdFont !== undefined) nerdFont = next.nerdFont;
      if (next.hide !== undefined) {
        ({ hide } = next);
        instead = null;
      }
      if (next.plain !== undefined) {
        ({ plain } = next);
        instead = null;
      }
      redraw();
    },
    selection: {
      text: () => selection?.text() ?? null,
      clear() {
        if (selection === null) return;
        dropSelection();
        request("input");
      },
    },
    stop() {
      stopped = true;
      cancelTimer?.();
      cancelScroll?.();
      offEvent();
      offDrain();
    },
  };
}
