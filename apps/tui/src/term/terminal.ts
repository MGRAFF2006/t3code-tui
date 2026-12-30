// oxlint-disable effecttsgo/global-timers -- no Effect in this layer, it must start at once and stop synchronously
import {
  capabilities as judge,
  emptyAnswers,
  multiplexer,
  notificationForm,
  record,
  simpleTerminal,
  type Answers,
  type Env,
} from "./capabilities.ts";
import { openDesktop, type Desktop, type OpenDesktop } from "./desktop.ts";
import { createEncoder } from "./encoder.ts";
import { openTty, type TerminalIo } from "./io.ts";
import { guard } from "./lifecycle.ts";
import { createMouse } from "./mouse.ts";
import { Output } from "./output.ts";
import { InputParser, type InputToken, type Unfinished } from "./parser.ts";
import { askTmux, backspaceIsDelete, copyWithSystem, copyWithTmux } from "./programs.ts";
import type { Reply } from "./replies.ts";
import * as Sequences from "./sequences.ts";
import type { Capabilities, Cursor, Terminal, TerminalEvent } from "./types.ts";

export interface TerminalOptions {
  /** A stand-in for the real terminal. Then signals and crashes are left alone as well. */
  readonly io?: TerminalIo;
  readonly env?: Env;
  /** A stand-in for the desktop. With a stand-in for the terminal there is none otherwise. */
  readonly desktop?: OpenDesktop;
  /** Sees every byte in both directions, for recordings. */
  readonly trace?: (direction: "in" | "out", bytes: Uint8Array) => void;
}

/** What `compat` and tests see in addition. */
export interface OpenTerminal extends Terminal {
  readonly answers: Answers;
  readonly roundTrip: number | null;
}

/**
 * Switched on only if they were off, and off again at the end: widths by whole characters, light and dark, size with the
 * input, and in xterm Esc in front of Alt+letter instead of another letter.
 */
const OUR_MODES = [2027, 2031, 2048, 1036, 1039];
const LATE_ANSWERS = 100;
const NEW_TMUX = 2_000;
const PROGRESS_ALIVE = 10_000;
const LEAVE_LIMIT = 1_000;
const MAX_CLIPBOARD = 1 << 20;

/** How long an unfinished piece may stay so. Only the first two can be a person's keys. */
const PATIENCE: Readonly<Record<Unfinished, number>> = {
  escape: 40,
  introducer: 100,
  character: 500,
  sequence: 1_000,
  string: 5_000,
  paste: 10_000,
};

const plain = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").slice(0, 500);

/**
 * Takes the terminal: raw input at once, the other screen with the first frame. Questions go out behind that frame, and
 * their answers raise `changed`.
 */
export function openTerminal(options: TerminalOptions = {}): OpenTerminal {
  const env = options.env ?? process.env;
  const simple = simpleTerminal(env);
  const real = options.io ?? openTty();
  const trace = options.trace;
  const io: TerminalIo =
    trace === undefined
      ? real
      : {
          ...real,
          write(bytes) {
            const taken = real.write(bytes);
            if (taken > 0) trace("out", bytes.subarray(0, taken));
            return taken;
          },
        };
  const now = () => performance.now();
  const answers = emptyAnswers();
  const listeners = new Set<(event: TerminalEvent) => void>();
  const drainListeners = new Set<() => void>();
  const mouse = createMouse(now);

  let state: "running" | "away" | "over" = "running";
  let entered = false;
  let asked = false;
  let size = io.size();
  let desktop: Desktop | null = null;
  let desktopAsked = false;
  let current: Capabilities = judge(env, answers);
  /** Attribute questions on the way. Each closes a round. */
  let rounds = 0;
  let title: string | null = null;
  let shape = 0;
  let progressShown = false;
  let imagesSent = false;
  /** Our numbers for notifications that may still be there. */
  const notified = new Map<string, string>();
  let notifications = 0;
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  let unfinishedTimer: ReturnType<typeof setTimeout> | null = null;
  let publishTimer: ReturnType<typeof setTimeout> | null = null;
  let tmuxTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (event: TerminalEvent) => {
    for (const listener of listeners) listener(event);
  };
  const outside = (sequence: string) => {
    if (multiplexer(env, answers.version) !== "tmux") return sequence;
    return answers.tmux?.passthrough ? Sequences.throughTmux(sequence) : "";
  };

  const output = new Output(
    io,
    now,
    () => {
      for (const listener of drainListeners) listener();
    },
    () => gone(),
  );

  const publish = () => {
    if (publishTimer !== null) clearTimeout(publishTimer);
    publishTimer = null;
    if (answers.settled) askDesktop();
    const judged = judge(env, answers);
    const next = { ...judged, notifications: judged.notifications ?? desktop?.kind ?? null };
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    if (state === "running") send({ type: "changed" });
  };

  /** Once, and only when the terminal has no notifications of its own. */
  const askDesktop = () => {
    const open = options.desktop ?? (options.io === undefined ? openDesktop : null);
    if (desktopAsked || open === null || notificationForm(answers) !== null) return;
    desktopAsked = true;
    const click = (id: string) => {
      if (state === "running") send({ type: "notification", id });
    };
    const gone = () => {
      desktop = null;
      publish();
    };
    void open(env, { click, gone }).then((opened) => {
      if (state === "over") opened?.stop();
      else {
        desktop = opened;
        publish();
      }
    });
  };

  const ask = (questions: string) => {
    if (questions === "") return;
    rounds++;
    output.write(questions + Sequences.ATTRIBUTES_QUERY);
  };

  const askColors = () => {
    if (!simple && state === "running" && answers.settled && rounds === 0)
      ask(Sequences.colorQueries(true));
  };

  /** tmux learns about the terminal outside a little after its start, and that terminal can change later. */
  const refreshTmux = async () => {
    answers.tmux = (await askTmux(env)) ?? answers.tmux;
    publish();
  };

  const askLater = async () => {
    if (simple) return;
    if (multiplexer(env, answers.version) === "tmux") {
      await refreshTmux();
      if (state !== "running") return;
      tmuxTimer = setTimeout(() => {
        void refreshTmux();
        if (answers.background === null) askColors();
      }, NEW_TMUX);
    } else if (multiplexer(env, answers.version) !== null) return;
    // A tmux that has just started does not know the colours outside yet.
    const colors = answers.background === null ? Sequences.colorQueries(true) : "";
    if (state === "running") ask(Sequences.laterQuestions(outside) + colors);
  };

  const ownShape = () => (answers.version?.startsWith("XTerm") ? (answers.cursorShape ?? 0) : 0);

  const switchOn = () =>
    OUR_MODES.filter((number) => answers.modes.get(number) === 2)
      .map((number) => Sequences.setMode(number, true))
      .join("");

  const onReply = (reply: Reply) => {
    if (reply.kind === "status") {
      output.answered();
      return;
    }
    record(answers, reply, size.columns, size.rows);
    if (reply.kind === "command" && reply.number === 99) {
      const id = notified.get(/^i=([^:;]+);/u.exec(reply.body)?.[1] ?? "");
      if (id !== undefined && state === "running") send({ type: "notification", id });
    }
    if (reply.kind === "resize") resized({ columns: reply.columns, rows: reply.rows });
    if (reply.kind === "scheme") {
      askColors();
      return;
    }
    if (reply.kind !== "attributes") {
      if (answers.settled) publishTimer ??= setTimeout(publish, LATE_ANSWERS);
      return;
    }
    rounds = Math.max(0, rounds - 1);
    if (!answers.settled) {
      answers.settled = true;
      if (state === "running") {
        const modes = switchOn();
        if (modes !== "") output.write(modes);
        void askLater();
      }
    }
    publish();
  };

  const onToken = (token: InputToken) => {
    if (token.type === "reply") {
      onReply(token.reply);
      return;
    }
    if (state !== "running") return;
    if (token.type === "mouse-report") {
      const event = mouse(token);
      if (event !== null) send(event);
      return;
    }
    send(token);
    if (token.type !== "focus" || !token.focused) return;
    if (answers.tmux !== null) void refreshTmux();
    if (!((answers.modes.get(2031) ?? 0) > 0)) askColors();
  };

  const parser = new InputParser(onToken, env.TERM === "linux");

  if (options.io === undefined)
    void backspaceIsDelete().then((known) => {
      parser.ctrlBackspace = known;
    });

  const onData = (bytes: Uint8Array) => {
    trace?.("in", bytes);
    if (unfinishedTimer !== null) clearTimeout(unfinishedTimer);
    unfinishedTimer = null;
    parser.feed(bytes);
    if (parser.unfinished === null) return;
    // With the Kitty keyboard Esc never comes as a single byte, so there it is the start of something longer.
    const split = parser.unfinished === "escape" && ((answers.keyboard ?? 0) & 1) !== 0;
    unfinishedTimer = setTimeout(
      () => {
        unfinishedTimer = null;
        parser.giveUp();
      },
      split ? PATIENCE.sequence : PATIENCE[parser.unfinished],
    );
  };

  const resized = (next: { readonly columns: number; readonly rows: number }) => {
    if (next.columns === size.columns && next.rows === size.rows) return;
    size = next;
    if (state === "running") send({ type: "resize", ...size });
  };

  const begin = () => {
    entered = true;
    return `${Sequences.enter(simple)}${title === null ? "" : `\x1b]2;${title}${Sequences.ST}`}${switchOn()}${Sequences.FRAME_START}${asked ? "" : Sequences.probes(simple)}\x1b[0m\x1b[2J`;
  };

  /** Puts everything back and swallows what is still on its way to us, so that the shell does not get it. */
  const leave = () => {
    if (unfinishedTimer !== null) clearTimeout(unfinishedTimer);
    if (publishTimer !== null) clearTimeout(publishTimer);
    if (tmuxTimer !== null) clearTimeout(tmuxTimer);
    unfinishedTimer = null;
    publishTimer = null;
    io.close();
    if (entered) {
      entered = false;
      const undo = OUR_MODES.filter((number) => answers.modes.get(number) === 2)
        .map((number) => Sequences.setMode(number, false))
        .join("");
      // These cannot put a title back. Without one they show their own.
      const untitled =
        title !== null && /^(?:WezTerm|ghostty)/.test(answers.version ?? "")
          ? `\x1b]2;${Sequences.ST}`
          : "";
      const images = imagesSent ? outside(Sequences.REMOVE_IMAGES) : "";
      const extra = `${undo}${untitled}${images}${shape === 0 ? "" : Sequences.cursorShape(ownShape())}${progressShown ? outside("\x1b]9;4;0\x1b\\") : ""}`;
      shape = 0;
      progressShown = false;
      if (progressTimer !== null) clearInterval(progressTimer);
      progressTimer = null;
      imagesSent = false;
      const answering = answers.settled || rounds > 0;
      const text = `${Sequences.leave(simple, extra)}${answering ? Sequences.ATTRIBUTES_QUERY : ""}`;
      if (output.finish(text, LEAVE_LIMIT) && answering) {
        rounds++;
        const trip = output.roundTrip;
        const end = now() + (trip === null ? LEAVE_LIMIT : Math.min(LEAVE_LIMIT, trip * 3 + 100));
        while (rounds > 0 && now() < end) {
          const bytes = io.read();
          if (bytes === null) io.sleep(3);
          else {
            trace?.("in", bytes);
            parser.feed(bytes);
          }
        }
      }
      rounds = 0;
    }
    output.stop();
    io.cooked();
  };

  const listen = () => io.open(onData, gone);

  const restore = () => {
    if (state === "over") return;
    const wasAway = state === "away";
    state = "over";
    unguard();
    desktop?.stop();
    if (!wasAway) leave();
  };

  function gone() {
    if (state === "over") return;
    entered = false;
    restore();
    if (options.io === undefined) process.exit(129);
  }

  const away = () => {
    state = "away";
    leave();
  };
  const back = () => {
    if (state !== "away") return;
    state = "running";
    listen();
    size = io.size();
    send({ type: "resize", ...size });
    send({ type: "changed" });
    // Frames were refused meanwhile, and whoever tried one waits to hear that it can go on.
    for (const listener of drainListeners) listener();
  };

  const unguard =
    options.io === undefined
      ? guard({
          restore,
          stopped: () => {
            if (state === "running") away();
          },
          continued: back,
          resized: () => resized(io.size()),
        })
      : () => {};
  listen();

  return {
    get columns() {
      return size.columns;
    },
    get rows() {
      return size.rows;
    },
    get capabilities() {
      return current;
    },
    get roundTrip() {
      return output.roundTrip;
    },
    answers,
    encode: createEncoder(
      () => current,
      outside,
      () => (imagesSent = true),
    ),
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onDrain(listener) {
      drainListeners.add(listener);
      return () => drainListeners.delete(listener);
    },
    writeFrame(bytes: string, cursor: Cursor | null) {
      if (state !== "running") return false;
      const wanted = Sequences.CURSOR_SHAPES[cursor?.shape ?? "bar"];
      const start = entered ? Sequences.FRAME_START : begin();
      const changeShape = cursor !== null && wanted !== shape;
      const end =
        cursor === null
          ? ""
          : `${changeShape ? Sequences.cursorShape(wanted === 0 ? ownShape() : wanted) : ""}\x1b[${cursor.y + 1};${cursor.x + 1}H${Sequences.SHOW_CURSOR}`;
      if (!output.frame(`${start}${bytes}${end}${Sequences.FRAME_END}`)) return false;
      if (changeShape) shape = wanted;
      if (!asked) {
        asked = true;
        rounds++;
        output.write(Sequences.questions(simple));
        output.fenceSent();
      }
      return true;
    },
    setTitle(text) {
      const next = plain(text);
      if (next === title || simple) return;
      title = next;
      if (entered) output.write(`\x1b]2;${title}${Sequences.ST}`);
    },
    async copy(text) {
      const data = Buffer.from(text, "utf8").toString("base64");
      const fits = data.length <= MAX_CLIPBOARD;
      const sequence = `\x1b]52;c;${data}${Sequences.ST}`;
      const inside = multiplexer(env, answers.version);
      if (inside === null && fits && current.clipboardWrite === "yes" && state === "running") {
        output.write(sequence);
        return "terminal";
      }
      if (await copyWithSystem(env, text)) return "system";
      if (env.TMUX && (await copyWithTmux(text))) return "terminal";
      if (!fits || current.clipboardWrite === "no" || state !== "running") return "failed";
      output.write(sequence);
      return "terminal";
    },
    notify(heading, body, id) {
      const form = notificationForm(answers);
      if (state !== "running") return;
      const [head, text] = [plain(heading), plain(body)];
      if (form === null) {
        desktop?.notify(head, text, id);
        return;
      }
      const st = Sequences.ST;
      const known = [...notified].find(([, each]) => each === id)?.[0];
      const number = known ?? `t3-${process.pid}-${(notifications += 1)}`;
      notified.set(number, id);
      const sequence =
        form === 99
          ? `\x1b]99;i=${number}:d=0:a=report;${head}${st}\x1b]99;i=${number}:d=1:p=body;${text}${st}`
          : form === 777
            ? `\x1b]777;notify;${head.replaceAll(";", ",")};${text}${st}`
            : `\x1b]9;${head}: ${text}${st}`;
      output.write(outside(sequence));
    },
    clearNotifications() {
      desktop?.clear();
      if (notificationForm(answers) === 99 && state === "running")
        for (const number of notified.keys())
          output.write(outside(`\x1b]99;i=${number}:p=close;${Sequences.ST}`));
      notified.clear();
    },
    bell() {
      if (state === "running") output.write("\x07");
    },
    progress(progress) {
      if (!current.progress || state !== "running") return;
      const code =
        progress === "none"
          ? "0"
          : progress === "busy"
            ? "3"
            : progress === "error"
              ? "2;100"
              : `1;${Math.round(Math.min(100, Math.max(0, progress)))}`;
      progressShown = progress !== "none";
      const sequence = outside(`\x1b]9;4;${code}${Sequences.ST}`);
      if (progressTimer !== null) clearInterval(progressTimer);
      // Ghostty takes it away after a while without news.
      progressTimer = progressShown
        ? setInterval(() => {
            if (state === "running") output.write(sequence);
          }, PROGRESS_ALIVE)
        : null;
      output.write(sequence);
    },
    async suspend(run) {
      if (state === "running") away();
      try {
        return await run();
      } finally {
        back();
      }
    },
    restore,
  };
}
