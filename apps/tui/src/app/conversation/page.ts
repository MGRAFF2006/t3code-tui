/**
 * The simple conversation page: messages as text, and the box that sends. It keeps to the contract in `types.ts`, so
 * that the full page can take its place.
 */
import type { Delivery, SendResult } from "../../client/types.ts";
import {
  clearedLine,
  createLine,
  type LineState,
  lineText,
  updateLine,
} from "../../ui/blocks/line.ts";
import {
  AT_END,
  drawReading,
  jump,
  markedIndex,
  type Measured,
  measureParts,
  type ReadingState,
  scrollBy,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "../../ui/blocks/reading.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { icon } from "../../ui/icons.ts";
import { age, count, running } from "../format.ts";
import {
  choiceFor,
  modeGroup,
  modelGroups,
  optionWords,
  PERMISSIONS,
  permissionGroup,
} from "../options/groups.ts";
import type { HintEntry, Status } from "../types.ts";
import { createParts } from "./parts.ts";
import { createRequestDock } from "./request.ts";
import {
  type Conversation,
  CONVERSATION_PLACES,
  type CreateConversation,
  type Where,
} from "./types.ts";

const LOADING_AFTER_MS = 300;
const PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";

export const createConversation: CreateConversation = (app, ref, options) => {
  const { client, clock } = app;
  const handle = client.open(ref);
  const draft = handle.draft;
  const partsOf = createParts();
  let where: Where = "write";
  let reading: ReadingState = AT_END;
  let all: Measured = measureParts([], 80, 1);
  let line: LineState = createLine({ text: draft.get(), multiline: true });
  /** Approvals that were on the screen while the text was written. Only they may be declined with it. */
  let begunBefore = draft.get() !== "";
  const opened = clock.now();

  const row = () => app.rowOf(ref);
  const host = () =>
    app.overview().hosts.find((each) => each.environmentId === ref.environmentId) ?? null;
  const away = () => {
    const now = host();
    return now !== null && now.phase !== "connected";
  };

  const requests = createRequestDock({
    now: clock.now,
    redraw: () => app.redraw(),
    blocked: (reason) => app.fail(reason),
    decide: (request, decision) =>
      app.act(() => handle.decide(request.id, decision.id), {
        say: `${decision.label}.`,
        busy: "Sending your answer",
      }),
    answer: (request, answers) =>
      app.act(() => handle.answer(request.id, answers), {
        say: "Answered.",
        busy: "Sending your answer",
      }),
  });
  const go = (next: Where) => {
    if (next === "request") {
      requests.focus();
      begunBefore = false;
    }
    where = next;
    app.redraw();
  };

  let known = false;
  const look = () => {
    const thread = handle.get();
    const had = requests.current() !== null;
    requests.update(thread.requests);
    const has = requests.current() !== null;
    // Opened while something waits: that is what the keys are for. Later it never takes them.
    if (!known && !thread.loading) {
      known = true;
      if (has && lineText(line) === "") where = "request";
    }
    if (had && !has && where === "request") where = "write";
    if (!had && has) begunBefore = lineText(line) !== "";
    app.redraw("data");
  };
  const stops = [
    handle.subscribe(look),
    handle.models.subscribe(() => app.redraw("data")),
    draft.subscribe(() => {
      if (draft.get() !== lineText(line)) line = createLine({ text: draft.get(), multiline: true });
      app.redraw("data");
    }),
    clock.later(LOADING_AFTER_MS, () => app.redraw("data")),
  ];
  look();
  if (options.find?.messageId) {
    const { messageId } = options.find;
    where = "read";
    void handle.reveal(messageId).then((found) => {
      if (!found.ok) {
        app.fail(found.message);
        return;
      }
      const entry = handle
        .get()
        .entries.find((each) => each.kind === "message" && each.id === messageId);
      if (entry)
        reading = { mark: entry.key, follow: false, anchor: { key: entry.key, offset: 0 } };
      app.redraw();
    });
  }

  const sent = (text: string, work: Promise<SendResult>) => {
    begunBefore = false;
    line = clearedLine(line);
    reading = AT_END;
    app.redraw();
    void work.then((result) => {
      if (result.ok) return;
      // The text goes back into the box, unless something new is there already.
      if (lineText(line) === "") {
        line = createLine({ text, multiline: true });
        draft.set(text);
      }
      app.fail(result.message);
    });
  };
  const deliver = (how: "enter" | "other"): Delivery => {
    const { running: busy, deliveries } = handle.get();
    if (!busy) return "send";
    const enter = app.settings().enterWhileWorking;
    const wanted = how === "enter" ? enter : enter === "queue" ? "steer" : "queue";
    return deliveries.includes(wanted) ? wanted : (deliveries[0] ?? "send");
  };
  const declines = () => {
    const request = requests.current();
    return request?.kind === "approval" && !begunBefore;
  };
  const submit = (how: "enter" | "other") => {
    const text = lineText(line);
    const thread = handle.get();
    if (text.trim() === "") {
      const first = thread.entries.find((entry) => entry.kind === "queued");
      if (how === "other" && first)
        void app.act(() => handle.sendQueuedNow(first.key), { say: "Sent now." });
      return;
    }
    draft.set(text);
    if (
      how === "enter" &&
      requests.current()?.kind === "question" &&
      requests.answerInWords(text)
    ) {
      line = clearedLine(line);
      draft.set("");
      return;
    }
    if (how === "enter" && declines()) {
      sent(
        text,
        handle.redirect(
          text,
          thread.requests.map((request) => request.id),
        ),
      );
      return;
    }
    sent(text, handle.send(text, declines() ? "queue" : deliver(how)));
  };

  const status = (width: number): Status => {
    const thread = handle.get();
    const now = clock.now();
    const machine = host();
    const request = requests.current();
    const queued = thread.entries.filter((entry) => entry.kind === "queued").length;
    const left = (): ReadonlyArray<Span> => {
      if (where === "write" && lineText(line) !== "" && request?.kind === "approval" && declines())
        return [
          inked(
            width < 70 ? "Enter declines and sends" : "Enter declines this and sends your message",
            "needs",
          ),
        ];
      if (machine && machine.phase !== "connected")
        return [
          icon("offline", { ink: "woke" }),
          inked(
            machine.phase === "blocked"
              ? ` ${machine.problem ?? `${machine.label} refuses this client`}`
              : machine.phase === "connecting"
                ? ` Connecting to ${machine.label}`
                : ` Reconnecting to ${machine.label}`,
            "woke",
          ),
        ];
      if (thread.problem) return [inked(thread.problem, "woke")];
      if (request) return [inked(`Waiting for you, ${age(row()?.updatedAt ?? now, now)}`, "needs")];
      if (thread.queuePaused && queued > 0)
        return [
          inked(
            `Stopped. ${count(queued, "queued message")} ${queued === 1 ? "waits" : "wait"}`,
            "woke",
          ),
        ];
      if (thread.running)
        return [
          icon("working"),
          inked(
            ` Working${thread.runningSince ? ` ${running(thread.runningSince, now)}` : ""}`,
            "working",
          ),
        ];
      return [];
    };
    const { model, modelLabel, runtimeMode, interactionMode } = thread.settings;
    const choice = choiceFor(handle.models.get(), model);
    const words = [
      modelLabel,
      ...(width > 70
        ? [
            choice ? optionWords(choice, model) : "",
            PERMISSIONS[runtimeMode],
            interactionMode === "plan" ? "Plan" : "",
          ]
        : []),
    ].filter(Boolean);
    return {
      left: left(),
      right: width > 50 && modelLabel !== "" ? [quiet(words.join(", "))] : [],
    };
  };

  const hints = (): ReadonlyArray<HintEntry> => {
    if (where === "request")
      return [
        { keys: requests.shortKeys(), label: "answer" },
        { id: "page.other", label: "write instead" },
        "app.stop",
        { id: "page.back", label: "read" },
      ];
    if (where === "read")
      return [
        "page.step",
        "page.enter",
        "page.copy",
        "thread.settle",
        { id: "page.other", label: requests.current() ? "answer" : "write" },
        { id: "page.back", label: "threads" },
        { id: "page.jump", label: "your messages" },
      ];
    return [
      "box.send",
      "box.other",
      ...(requests.current() ? [{ id: "page.other", label: "back to the request" }] : []),
      ...(away() ? ["app.goOn"] : []),
      "app.stop",
      { id: "page.back", label: "read" },
      "app.options",
      "box.newLine",
      ...(handle.get().running ? [] : ["app.new"]),
    ];
  };

  const enter = () => {
    const key = all.parts[markedIndex(reading, all)]?.block.key;
    const entry = handle.get().entries.find((each) => each.key === key);
    if (!entry) return;
    if (entry.kind === "fold" || entry.kind === "work" || entry.kind === "subagents")
      handle.toggle(entry.key);
    else if (entry.kind === "subagent" && entry.thread)
      app.openThread(entry.thread, { over: true });
    else if (entry.kind === "queued")
      void app.act(() => handle.sendQueuedNow(entry.key), { say: "Sent now." });
    else if (entry.kind === "unconfirmed")
      void handle.retryUnconfirmed(entry.key).then((result) => {
        if (!result.ok) app.fail(result.message);
      });
  };
  const set = (next: ReadingState) => {
    reading = next;
    const { hasEarlier, loadingEarlier } = handle.get();
    if (hasEarlier && !loadingEarlier && !next.follow && topOf(next, all) < all.height)
      void app.act(() => handle.loadEarlier());
    app.redraw();
  };

  const page: Conversation = {
    key: `thread:${ref.environmentId}:${ref.threadId}`,
    stays: true,
    thread: () => ref,
    submit,
    away,
    canSendQueued: () =>
      lineText(line) === "" && handle.get().entries.some((entry) => entry.kind === "queued"),
    title: () => {
      const now = row();
      return {
        text: now?.title ?? handle.get().title,
        ...(now?.projectTitle && { where: now.projectTitle }),
      };
    },
    places: () => CONVERSATION_PLACES[where],
    hints,
    status,
    corner: () => {
      const phase = host()?.phase;
      return away() && phase !== "connecting" ? [inked("offline", "woke", { bold: true })] : null;
    },
    marked: () => ["thread"],
    ticking: () => handle.get().running,
    drawn: () => {
      const { upTo } = handle.get();
      if (upTo > 0) handle.seen(upTo);
    },
    hidden: () => handle.hidden(),
    body: (surface, view) => {
      const thread = handle.get();
      const { width, height } = surface;
      if (thread.entries.length === 0) {
        if (!thread.loading) surface.text(3, 1, "Nothing was said here yet.", QUIET);
        else if (clock.now() - opened >= LOADING_AFTER_MS) surface.text(3, 1, "Loading", QUIET);
        return { above: 0, below: 0 };
      }
      // One empty row keeps the newest line off the rule below it.
      const room = Math.max(1, height - (view.small ? 0 : 1));
      all = measureParts(partsOf(thread.entries, clock.now()), width, room);
      return drawReading(surface.sub({ x: 0, y: 0, width, height: room }), reading, all, {
        focused: view.focused && where === "read",
        align: "bottom",
        onWheel: (rows) => set(scrollBy(reading, all, rows)),
        onMark: (key) => {
          reading = { ...reading, mark: key };
          go("read");
          enter();
        },
      });
    },
    line: () => {
      const request = requests.current();
      const machine = host();
      return {
        state: line,
        placeholder:
          request?.kind === "approval"
            ? "Tab to decline and say what to do instead"
            : request
              ? "Tab to type your answer"
              : machine && away()
                ? `Keep writing. Messages are sent when ${machine.label} is back.`
                : PLACEHOLDER,
        focused: where === "write",
        focus: () => go("write"),
        change: (next) => {
          const changed = next.document !== line.document;
          line = next;
          if (!changed) return;
          const text = lineText(line);
          if (text === "") begunBefore = false;
          draft.set(text);
        },
      };
    },
    dock: () => requests.dock(where === "request", where === "write"),
    before: (event) => (where === "request" && event.type === "key" ? requests.key(event) : false),
    event: (event) => {
      if (event.type !== "paste") return false;
      go("write");
      const { state } = pasteInto(line, event.text);
      page.line?.()?.change(state);
      return true;
    },
    back: () => {
      if (where === "read") return false;
      go("read");
      return true;
    },
    moves: {
      step: (by) => {
        if (where === "read") set(step(reading, all, by));
      },
      turn: (by) => set(turnPage(reading, all, by)),
      edge: (to) => set(to === "start" ? toStart(reading, all) : toEnd(reading, all)),
      jump: (by) => set(jump(reading, all, by)),
      enter: () => (where === "read" ? enter() : submit("enter")),
      other: () => {
        const waits = requests.current() !== null;
        go(
          where === "write"
            ? waits
              ? "request"
              : "read"
            : where === "read" && waits
              ? "request"
              : "write",
        );
      },
      copy: () => {
        const key = all.parts[markedIndex(reading, all)]?.block.key;
        const entry = handle.get().entries.find((each) => each.key === key);
        if (entry && "text" in entry) app.copy(entry.text, "Text");
        else if (entry && "label" in entry) app.copy(entry.label, "Text");
        else app.say("There is no text to copy here.");
      },
    },
    stop: () => {
      const { running: busy, runningSince } = handle.get();
      if (!busy) return null;
      return {
        name: "Stop this turn",
        // Another turn may have begun meanwhile, and nobody asked to stop that one.
        still: () => handle.get().running && handle.get().runningSince === runningSince,
        run: () => void app.act(() => handle.interrupt(), { say: "Stopped." }),
      };
    },
    goOn: () => {
      const machine = host();
      if (machine && away() && !machine.signIn)
        return { words: "try now", run: () => client.retry(machine.environmentId) };
      if (handle.get().queuePaused)
        return {
          words: "resume",
          run: () => void app.act(() => handle.resumeQueue(), { say: "The queue goes on." }),
        };
      return null;
    },
    carries: () => {
      const { model } = handle.get().settings;
      return model.model === "" ? null : { model };
    },
    options: () => {
      const { model, runtimeMode, interactionMode } = handle.get().settings;
      if (model.model === "") return null;
      return {
        title: "Options for this thread",
        placeholder: "Type to filter: sonnet, low, supervised, plan",
        groups: () => {
          const models = handle.models.get();
          const choice = choiceFor(models, model);
          return [
            ...modelGroups({
              models,
              selection: model,
              setModel: (next) => void app.act(() => handle.setModel(next)),
            }),
            permissionGroup(
              choice,
              runtimeMode,
              (mode) => void app.act(() => handle.setRuntimeMode(mode)),
            ),
            ...modeGroup(
              choice,
              interactionMode,
              (mode) => void app.act(() => handle.setInteractionMode(mode)),
            ),
          ];
        },
      };
    },
    close: () => {
      for (const stop of stops) stop();
      handle.close();
    },
  };
  return page;
};

const pasteInto = (line: LineState, text: string) => updateLine(line, { type: "paste", text });
