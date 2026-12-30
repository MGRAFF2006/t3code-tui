/** The conversation: what was said and done above, and the box that sends below it. */
import type { TerminalEvent } from "../../term/types.ts";
import { createLine } from "../../ui/blocks/line.ts";
import { inked, QUIET } from "../../ui/blocks/text.ts";
import { choiceFor, modeGroup, modelGroups, permissionGroup } from "../options/groups.ts";
import { firstNew, waits } from "./arrange.ts";
import { clipboardImage } from "./attach.ts";
import { browse } from "./browse.ts";
import { loadReferences } from "../files/named.ts";
import { createAgents } from "./agents.ts";
import { openDiff } from "../diff/open.ts";
import { createBox } from "./box.ts";
import { createFind } from "./find.ts";
import { actsOf } from "./marked.ts";
import { createOpens } from "./opens.ts";
import { editOutside } from "./outside.ts";
import { createPictures } from "./pictures.ts";
import { createReader } from "./reader.ts";
import { type Asked, createRequests, type Decision } from "./request.ts";
import { createSending } from "./sending.ts";
import { hintsOf, placeholderOf, statusOf } from "./status.ts";
import { createSuggesting } from "./suggestions.ts";
import {
  type Conversation,
  CONVERSATION_PLACES,
  type CreateConversation,
  type Desk,
  type Where,
} from "./types.ts";
import { createView } from "./view.ts";

const LOADING_AFTER_MS = 300;
const ANSWERING = "Sending your answer";

const SAID: Partial<Record<Decision["id"], string>> = {
  accept: "Allowed once.",
  acceptForSession: "Allowed for this session.",
  decline: "Declined.",
};
const saidAs = ({ id, label, project }: Decision) =>
  project ? "Always allowed in this project." : (SAID[id] ?? `${label}.`);

export const createConversation: CreateConversation = (app, ref, options) => {
  const { client, clock } = app;
  const handle = client.open(ref);
  const redraw = () => app.redraw();
  const dataCame = () => app.redraw("data");
  const opened = clock.now();
  let where: Where = "write";
  let begunBefore = false;
  let backAt: number | null = null;
  let wasAway = false;
  let isSmall = false;
  /** Everything newer was not here when the person left. Taken once, so the line stays where it is. */
  let newSince: number | null = null;
  let known = false;
  let searched: ReturnType<typeof handle.get>["entries"] = [];

  const row = () => app.rowOf(ref);
  const host = () =>
    app.overview().hosts.find((each) => each.environmentId === ref.environmentId) ?? null;
  const away = () => {
    const now = host();
    return now !== null && now.phase !== "connected";
  };

  const reader = createReader(() => {
    loadEarlier();
    redraw();
  });
  const opens = createOpens(handle, dataCame);
  const agents = createAgents(client, ref, dataCame);
  const pictures = createPictures(app, ref.environmentId, {
    webUrl: () => handle.get().webUrl,
    changed: () => {
      const marked = reader.marked();
      if (marked?.kind === "attachment") reader.showWhole(marked.key);
      dataCame();
    },
  });
  const find = createFind(handle, {
    search: (query) => {
      view.sync(reader, shown());
      return reader.search(query);
    },
    isAbove: reader.isAbove,
    show: ({ key, line }) => reader.showRow(key, line),
    redraw: dataCame,
  });
  const box = createBox(handle.draft, {
    changed: redraw,
    fail: app.fail,
    typed: (text) => {
      if (text === "") begunBefore = false;
    },
  });
  const requests = createRequests({
    now: clock.now,
    redraw,
    fail: app.fail,
    closed: () =>
      away()
        ? `${host()?.label ?? "The machine"} is not connected. This can be answered when it is back.`
        : null,
    decide: (request, decision) =>
      app.act(() => handle.decide(request.id, decision.id), {
        say: saidAs(decision),
        busy: ANSWERING,
      }),
    answer: (request, answers) =>
      app.act(() => handle.answer(request.id, answers), { say: "Answered.", busy: ANSWERING }),
    dismiss: (request) =>
      app.act(() => handle.dismiss(request.id), { say: "Dismissed.", busy: ANSWERING }),
    implement: async (plan, at) => {
      const started = await app.busy("Starting", handle.implementPlan(plan.planId, at));
      if (!started.ok) app.fail(started.message);
      else if (at === "new thread") app.openThread(started.ref);
      else reader.toEnd();
      return started.ok;
    },
  });
  const view = createView({ app, handle, opens, agents, pictures, ref });

  const go = (next: Where) => {
    if (next === "request") {
      requests.focus();
      begunBefore = false;
    }
    where = next;
    redraw();
  };
  const desk: Desk = {
    app,
    ref,
    handle,
    box,
    reader,
    requests,
    opens,
    find,
    agents,
    pictures,
    where: () => where,
    go,
    row,
    host,
    away,
    begunBefore: () => begunBefore,
  };
  const sending = createSending(desk);
  const suggesting = createSuggesting({
    box,
    start: () => client.suggest(ref),
    submit: () => sending.submit("enter"),
    redraw,
  });

  function loadEarlier() {
    const { hasEarlier, loadingEarlier } = handle.get();
    if (hasEarlier && !loadingEarlier && reader.nearStart())
      void app.act(() => handle.loadEarlier());
  }

  const asked = (): ReadonlyArray<Asked> => {
    const thread = handle.get();
    if (thread.requests.length > 0 || thread.running || row()?.planReady !== true)
      return thread.requests;
    const plan = thread.entries.findLast((entry) => entry.kind === "plan" && !entry.live);
    return plan?.kind === "plan"
      ? [{ kind: "plan", id: plan.key, planId: plan.planId, title: plan.title }]
      : [];
  };

  const look = () => {
    const thread = handle.get();
    const before = requests.current();
    requests.update(asked());
    const now = requests.current();
    if (!known && !thread.loading && thread.entries.length > 0) {
      known = true;
      // Opened while something waits: that is what the keys are for. Later it never takes them.
      if (now !== null && box.isEmpty() && where === "write") go("request");
      const first = firstNew(thread.entries, thread.seenAt);
      if (first !== null && !options.find) {
        newSince = thread.seenAt;
        const answer = thread.entries.findLast(
          (entry) => entry.kind === "message" && entry.from === "agent" && entry.at > newSince!,
        );
        reader.show("new", answer?.key ?? first);
      }
    }
    if (now?.kind === "plan" && before?.id !== now.id) opens.setLevel(now.id, 2);
    if (now?.id !== before?.id && now !== null && where !== "request")
      begunBefore = !box.isEmpty() && box.mode() === null;
    if (now === null && where === "request") where = "write";
    const phase = host()?.phase;
    if (phase === "connected" && wasAway) {
      wasAway = false;
      backAt = clock.now();
      clock.later(4_000, dataCame);
    } else if (phase === "reconnecting" || phase === "offline") wasAway = true;
    const marked = where === "read" ? reader.marked() : null;
    opens.tend(thread, marked && "entry" in marked ? marked.entry : null);
    dataCame();
  };
  const requestTexts = () =>
    handle
      .get()
      .requests.flatMap((request) =>
        request.kind === "question"
          ? request.questions.map(({ text }) => text)
          : [request.detail ?? "", request.title, request.reason ?? ""].filter(Boolean),
      );

  const shown = () => ({ newSince, asked: requestTexts(), away: away() });

  const stops = [
    handle.subscribe(look),
    client.overview.subscribe(look),
    handle.models.subscribe(dataCame),
    clock.later(LOADING_AFTER_MS, dataCame),
  ];
  look();
  void loadReferences().then(dataCame);

  let backTo: { readonly where: Where; readonly scroll: () => void } | null = null;
  const startFind = (text = "") => {
    backTo = { where, scroll: reader.keep() };
    const from = reader.marked()?.key ?? null;
    box.enter({ kind: "find", key: "find" }, createLine({ text }));
    find.start(from);
    where = "write";
    find.set(text);
  };
  const leaveMode = (to: Where) => {
    find.stop();
    box.leave();
    go(to);
  };
  if (options.find) {
    const { text, messageId } = options.find;
    startFind(text);
    if (messageId !== null)
      void handle.reveal(messageId).then((found) => {
        if (!found.ok) {
          app.fail(found.message);
          return;
        }
        const entry = handle
          .get()
          .entries.find((each) => each.kind === "message" && each.id === messageId);
        if (entry) reader.show(entry.key);
      });
  }

  const openInBrowser = () => {
    const marked = where === "read" ? reader.marked() : null;
    if (marked?.kind === "attachment") pictures.view(marked.file);
    else browse(app, handle.get().webUrl);
  };
  const acts = () =>
    actsOf(desk, where === "read" ? reader.marked() : null, {
      browse: openInBrowser,
      openChanges: ({ entry }) => void openDiff(app, ref, { kind: "turn", runId: entry.runId }),
    });
  const markedTurn = () => {
    const marked = reader.marked();
    if (marked === null) return null;
    if (marked.kind === "agents") return marked.agents[0]?.runId ?? null;
    return "entry" in marked ? marked.entry.runId : null;
  };

  const page: Conversation = {
    key: `thread:${ref.environmentId}:${ref.threadId}`,
    stays: true,
    thread: () => ref,
    away,
    submit: (how) => {
      sending.submit(how);
      suggesting.follow();
    },
    submitWords: sending.words,
    canSubmitOther: sending.canOther,
    canSendQueued: sending.canSendQueued,
    acts,
    openAll: {
      isOpen: () => opens.isTurnOpen(handle.get().entries, markedTurn()),
      run: () => opens.toggleTurn(markedTurn()),
    },
    markedItem: () => reader.marked(),
    desk,
    openInBrowser,
    pasteImage: () =>
      void clipboardImage().then((bytes) => {
        if (bytes === null) {
          app.fail(
            process.env.SSH_CONNECTION
              ? "Images in the clipboard do not arrive over SSH. Paste the path of a file instead."
              : "There is no image in the clipboard.",
          );
          return;
        }
        go("write");
        void box.attach({ name: "clipboard.png", bytes });
      }),
    editOutside: editOutside(app, box),
    title: () => {
      const now = row();
      const { parent } = handle.get();
      if (parent !== null)
        return {
          text: `‹ ${parent.title}   ${now?.title ?? handle.get().title}`,
          ...(now?.projectTitle && { where: now.projectTitle }),
        };
      return {
        text: now?.title ?? handle.get().title,
        ...(now?.projectTitle && { where: now.projectTitle }),
      };
    },
    places: () => CONVERSATION_PLACES[where],
    hints: () => hintsOf(desk, acts(), suggesting.open()),
    status: (width) => {
      return statusOf(desk, sending, {
        width,
        backAt,
        // Without a rule under the title there is no other place that says it.
        above: isSmall ? view.above() : 0,
      });
    },
    corner: () => {
      const phase = host()?.phase;
      return away() && phase !== "connecting" ? [inked("offline", "woke", { bold: true })] : null;
    },
    marked: () => {
      const { edit, remove } = acts();
      const item = where === "read" ? reader.marked() : null;
      const isMessage =
        item?.kind === "attachment" || (item?.kind === "entry" && item.entry.kind === "message");
      return edit || remove || isMessage ? ["message", "thread"] : ["thread"];
    },
    ticking: () => {
      const { running, entries } = handle.get();
      return (
        running || entries.some((entry) => entry.kind === "fold" && (entry.agents?.active ?? 0) > 0)
      );
    },
    drawn: () => {
      const { upTo, loading } = handle.get();
      if (!known || loading || upTo === 0 || !view.endWasDrawn()) return;
      handle.seen(upTo);
    },
    hidden: () => handle.hidden(),
    body: (surface, { focused, small }) => {
      const thread = handle.get();
      const { width, height } = surface;
      isSmall = small;
      if (thread.entries.length === 0) {
        view.nothingDrawn();
        if (!thread.loading) surface.text(3, 1, "Nothing was said here yet.", QUIET);
        else if (clock.now() - opened >= LOADING_AFTER_MS) surface.text(3, 1, "Loading", QUIET);
        return { above: 0, below: 0 };
      }
      // One empty row keeps the newest line off the rule below it.
      const room = Math.max(1, height - (small && page.dock?.() === null ? 0 : 1));
      const entriesBefore = searched;
      const seen = view.draw(surface.sub({ x: 0, y: 0, width, height: room }), reader, {
        focused: focused && where === "read",
        ...shown(),
        find: box.mode()?.kind === "find" ? { query: find.query(), at: find.at() } : null,
        onMark: (key) => {
          const again = where === "read" && reader.marked()?.key === key;
          if (where !== "read" && box.mode()?.kind !== "queued" && box.mode()?.kind !== "from") {
            if (box.mode() !== null) leaveMode("read");
            go("read");
          }
          reader.mark(key);
          // The first click only shows where it is, except on what is there to be opened.
          const act = acts().enter;
          if (act && (again || act.words === "open" || act.words === "close")) act.run();
        },
      });
      // What came in is laid out now, so it can be searched.
      searched = thread.entries;
      if (entriesBefore !== searched) clock.later(0, find.update);
      return seen;
    },
    line: () => ({
      state: box.line(),
      placeholder: placeholderOf(desk),
      focused: where === "write",
      focus: () => go("write"),
      change: (next) => {
        const moved = next !== box.line();
        const before = box.text();
        box.change(next);
        if (box.mode()?.kind === "find") {
          if (box.text() !== before) find.set(box.text());
        } else if (moved) suggesting.follow();
      },
    }),
    dock: () => suggesting.dock() ?? requests.dock(where, !box.isEmpty()),
    before: (event) => before(event),
    event: (event) => {
      if (event.type !== "paste") return false;
      go("write");
      box.paste(event.text);
      return true;
    },
    back: () => {
      if (where === "read") return false;
      if (box.mode()?.kind === "find" && backTo !== null) {
        leaveMode(
          backTo.where === "request" && requests.current() === null ? "read" : backTo.where,
        );
        backTo.scroll();
      } else if (box.mode() !== null) leaveMode("read");
      else go("read");
      return true;
    },
    moves: {
      step: (by) => {
        if (where === "read") reader.step(by);
        else if (box.mode()?.kind === "find") find.go(by < 0 ? "older" : "newer");
      },
      turn: (by) => reader.turn(by),
      edge: (to) => reader.edge(to),
      jump: (by) => reader.jump(by),
      enter: () => acts().enter?.run(),
      find: () => {
        if (box.mode()?.kind === "find") find.go("older");
        else startFind();
      },
      other: () => {
        if (box.mode() !== null) {
          leaveMode("read");
          return;
        }
        const waiting = requests.current() !== null;
        if (where === "write") go(waiting ? "request" : "read");
        else go(where === "read" && waiting ? "request" : "write");
      },
      copy: () => {
        const { copy } = acts();
        if (copy) copy.run();
        else app.say("There is no text to copy here.");
      },
    },
    stop: () => {
      const { running, runningSince, background } = handle.get();
      if (!running && background.length > 0)
        return {
          name: `Stop ${background.length === 1 ? background[0]!.label : "the work in the background"}`,
          still: () => !handle.get().running && handle.get().background.length > 0,
          run: () => void app.act(() => handle.interrupt(), { say: "Stopped." }),
        };
      if (!running) return null;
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
      const { resumable } = handle.get();
      if (resumable === null) return null;
      return {
        words: "resume",
        run: () =>
          void app.act(() => handle.resume(), {
            say: resumable === "queue" ? "The queue goes on." : "It goes on.",
          }),
      };
    },
    carries: () => {
      const { model, runtimeMode } = handle.get().settings;
      return model.model === "" ? null : { model, runtimeMode };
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
      suggesting.close();
      agents.close();
      box.close();
      handle.close();
    },
  };

  const before = (event: TerminalEvent): boolean => {
    if (where === "request") return event.type === "key" && requests.key(event);
    if (where !== "write") return false;
    if (event.type === "paste") {
      if (box.mode()?.kind === "find") return false;
      box.paste(event.text);
      suggesting.follow();
      return true;
    }
    if (event.type !== "key") return false;
    if (box.mode()?.kind === "find" && (event.key === "up" || event.key === "down")) {
      find.go(event.key === "up" ? "older" : "newer");
      return true;
    }
    if (event.key === "up" && box.mode() === null)
      box.offerSent(
        handle
          .get()
          .entries.flatMap((entry) =>
            (entry.kind === "message" && entry.from === "you") || waits(entry)
              ? [(entry as { readonly text: string }).text]
              : [],
          ),
      );
    return suggesting.key(event);
  };
  return page;
};
