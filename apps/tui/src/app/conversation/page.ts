/** The conversation: what was said and done above, and the box that sends below it. */
import { fromText } from "../../ui/editor/document.ts";
import type { TerminalEvent } from "../../term/types.ts";
import { inked, paragraph, QUIET } from "../../ui/blocks/text.ts";
import { mayNot } from "../rights.ts";
import { pasteImage } from "./attach.ts";
import { browse } from "../browse.ts";
import { loadReferences } from "../files/named.ts";
import { createAgents } from "./agents.ts";
import { openDiff } from "../diff/open.ts";
import { createBox } from "./box.ts";
import { createChildren } from "./children.ts";
import { createCommands } from "./commands.ts";
import { createFacts, threadOptions } from "./facts.ts";
import { createFind } from "./find.ts";
import { actsOf, removeQueued } from "./marked.ts";
import { createOpens } from "./opens.ts";
import { editOutside } from "./outside.ts";
import { createPictures } from "./pictures.ts";
import { createRefused } from "./refused.ts";
import { createQueuedEdit } from "./queued-edit.ts";
import { createReader } from "./reader.ts";
import { createSending } from "./sending.ts";
import { hintsOf, kindsOf, titleOf, placeholderOf, statusOf } from "./status.ts";
import { createSuggesting } from "./suggestions.ts";
import {
  type Conversation,
  CONVERSATION_PLACES,
  type CreateConversation,
  type Desk,
  type Where,
} from "./types.ts";
import { createView } from "./view.ts";
import { createFinding } from "./finding.ts";
import { boxKey } from "./box-keys.ts";
import { createKeyWatch } from "./pasted-key.ts";
import { createAnswering } from "./answering.ts";
import { readsOnly } from "./moved.ts";
import { toDraft, withSpoken } from "../voice/spoken.ts";
import { createRunning, lastTurn } from "./running.ts";
import { createMachine } from "./machine.ts";
import { createTurnChanges } from "./turn-changes.ts";
import { createVisits } from "./visits.ts";

/** As in T3's other clients, so that every agent takes it. */
const LARGEST_IMAGE = 2_000;
/** For so long somebody may still follow the hint that stood there before. */
const READ_HINT_MS = 1_500;
const OPENING_MS = 2_000;
const LOADING_AFTER_MS = 300;
export const createConversation: CreateConversation = (app, ref, options) => {
  const { client, clock } = app;
  const handle = client.open(ref);
  if (app.settings().backgroundUpdates === "folded") handle.foldUpdates(true);
  const redraw = () => app.redraw();
  const dataCame = () => app.redraw("data");
  const opened = clock.now();
  let where: Where = "write";
  let begunBefore = false;
  let isSmall = false;
  let known = false;
  let wentAway = false;
  let touched = false;
  /** A request came or went since the last key, so the hint that somebody read may name another way for Tab. */
  let changed: { readonly to: "asked" | "free"; readonly at: number } | null = null;
  const statusAtOpen = app.rowOf(ref)?.status;
  const waitedAtOpen = statusAtOpen === "approval" || statusAtOpen === "input";
  /** Tab left the field of a secret for the box, so an empty box is meant. */
  let leftSecret = false;
  let searched: ReturnType<typeof handle.get>["entries"] = [];

  const row = () => app.rowOf(ref);
  const machine = createMachine(app, ref, dataCame);
  const { host, away } = machine;
  const reader = createReader(() => {
    loadEarlier();
    redraw();
  });
  const visits = createVisits({
    client,
    ref,
    now: clock.now,
    reader,
    startsAtMine: () => app.settings().openAt === "mine",
  });
  const opens = createOpens(handle, dataCame);
  const children = createChildren(client, () => look());
  const agents = createAgents(client, ref, children, () => look());
  const pictures = createPictures(app, ref.environmentId, {
    webUrl: () => handle.get().webUrl,
    images: handle.images,
    changed: () => {
      const marked = reader.marked();
      if (marked?.kind === "attachment") reader.showWhole(marked.key);
      dataCame();
    },
  });
  const refused = createRefused(() => lastTurn({ handle }));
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
    largest: () => (app.settings().shrinkImages ? LARGEST_IMAGE : null),
    beforeFiles: () => {
      const question = requests.question();
      if (box.mode() !== null || question === null || !requests.takesWords() || begunBefore) return;
      box.enter({
        kind: "answer",
        key: `${question.request}:${question.id}`,
        text: box.text(),
        files: {
          own: [],
          draft: handleOf({ id: question.request }).answerBox(question.request, question.id),
        },
      });
      go("write");
    },
    typed: (text) => {
      if (text === "") {
        begunBefore = false;
        // An empty box is where somebody would type it next.
        toSecret();
      }
    },
  });
  const answering = createAnswering({
    app,
    handle,
    children,
    pictures,
    refused,
    changed: dataCame,
    closed: () =>
      away()
        ? `${host()?.label ?? "The machine"} is not connected. This can be answered when it is back.`
        : mayNot(app, ref.environmentId, "orchestration:operate"),
    implemented: () => reader.toEnd(),
    planReady: () => row()?.planReady === true,
    desk: () => desk,
    write: (text) => {
      go("write");
      box.put(fromText(text));
      suggesting.follow();
    },
  });
  const { requests, handleOf } = answering;
  const view = createView({ app, handle, opens, agents, pictures, refused, ref });

  let isLeft = false;
  const go = (next: Where) => {
    if (next === "request") begunBefore = false;
    where = next;
    redraw();
  };
  /** The one request that takes the cursor by itself: otherwise a password is typed where everybody can read it. */
  const toSecret = () => {
    if (requests.current()?.kind !== "secret" || leftSecret) return;
    if (where === "write" && box.mode() === null && box.isEmpty()) go("request");
  };
  const pastedKey = createKeyWatch(box, dataCame);
  const desk: Desk = {
    pastedKey,
    app,
    ref,
    handle,
    box,
    get edit() {
      return edit;
    },
    reader,
    requests,
    opens,
    find,
    agents,
    pictures,
    refused,
    appearedAt: answering.appearedAt,
    askedBy: () => {
      const now = requests.current();
      return now && children.of(now.id);
    },
    knows: (command) => commands.knows(command),
    holdsBack: () => requests.current()?.kind === "secret" && where === "write",
    where: () => where,
    go,
    row,
    host,
    away,
    begunBefore: () => begunBefore,
    ...createFacts(app, handle, {
      current: requests.current,
      updatedAt: () => row()?.updatedAt,
      cameAt: answering.cameAt,
      changed: dataCame,
    }),
  };
  let isShown = () => false;
  const edit = createQueuedEdit(desk, {
    isShown: () => isShown(),
    remove: (entry) => removeQueued(desk, entry),
  });
  const running = createRunning(desk);
  const lookAtChanges = createTurnChanges(
    desk,
    () => app.page() === page && requests.current() === null && view.endWasDrawn(),
  );
  const commands = createCommands({
    app,
    desk: () => desk,
    start: () => client.suggest(ref),
    isChoosing: () => suggesting.open(),
    changed: redraw,
  });
  const sending = createSending(desk, commands);
  const suggesting = createSuggesting({
    box,
    start: () => client.suggest(ref),
    isAsked: () => requests.current() !== null,
    submit: () => sending.submit("enter"),
    redraw,
  });

  function loadEarlier() {
    const { hasEarlier, loadingEarlier } = handle.get();
    if (hasEarlier && !loadingEarlier && reader.nearStart())
      void app.act(() => handle.loadEarlier());
  }

  /** In the list or another thread. A diff, a terminal or an agent of this one is only a look aside. */
  const isElsewhere = () => {
    const now = app.page();
    if (now === page) return false;
    if (now.places().includes("list")) return true;
    const other = now.thread?.()?.threadId;
    const parent = (now as Partial<Conversation>).desk?.handle.get().parent?.ref.threadId;
    // Projects, settings and the like belong to no thread, and whoever closes them goes on reading.
    return other !== undefined && other !== ref.threadId && parent !== ref.threadId;
  };
  const arrive = () => {
    if (!wentAway || app.page() !== page) return;
    wentAway = false;
    if (box.mode() !== null) return;
    go(requests.current() !== null && box.isEmpty() ? "request" : "write");
    if (visits.back()) look();
  };

  const look = () => {
    const thread = handle.get();
    const before = requests.current();
    if (
      thread.entries.some(
        ({ kind, ...entry }) =>
          kind === "subagent" || (kind === "fold" && "agents" in entry && entry.agents !== null),
      )
    )
      agents.want();
    const status = row()?.status;
    children.follow(
      agents.all(),
      thread.requests.length === 0 && (status === "approval" || status === "input"),
    );
    answering.take(known);
    const now = requests.current();
    if (box.mode()?.kind === "answer" && now?.id !== before?.id) box.leave();
    if (!thread.loading && thread.entries.length > 0) {
      if (!known) {
        known = true;
        if (thread.parent?.readOnly) {
          running.belongsTo(client.agents(thread.parent.ref));
          // It takes no messages, so there is nothing to write here.
          if (box.isEmpty() && where === "write") where = "read";
        }
        // Opened while something waits: that is what the keys are for. Later it never takes them.
        if (readsOnly(desk) !== null) lookOnly();
        else if (now !== null && box.isEmpty() && where === "write") go("request");
      } else if (!touched && where !== "read" && readsOnly(desk) !== null) lookOnly();
      else if (
        // What waits can come a moment after the thread. Until a key was pressed that is still the opening.
        before === null &&
        now !== null &&
        !touched &&
        // Only what already waited then. Whoever sits in the thread keeps the cursor.
        waitedAtOpen &&
        clock.now() - opened < OPENING_MS &&
        box.isEmpty() &&
        where === "write"
      )
        go("request");
      if (!options.find) visits.look(thread);
    }
    if (now?.kind === "plan" && before?.id !== now.id) opens.setLevel(now.id, 2);
    if (now?.id !== before?.id && now !== null && where !== "request")
      begunBefore = !box.isEmpty() && box.mode() === null;
    if (now?.id !== before?.id) leftSecret = false;
    if ((now === null) !== (before === null))
      changed = { to: now === null ? "free" : "asked", at: clock.now() };
    // The secret had taken the cursor by itself, so what follows it does not get it.
    const wasSecret = before?.kind === "secret" && now?.kind !== "secret";
    if (where === "request" && (now === null || wasSecret)) where = "write";
    // What was typed belongs to no request that waits now.
    if (edit.follow()) begunBefore = true;
    toSecret();
    machine.look();
    const marked = where === "read" ? reader.marked() : null;
    opens.tend(thread, marked && "entry" in marked ? marked.entry : null);
    if (known) lookAtChanges();
    dataCame();
  };
  function lookOnly(): void {
    // Tab still leads into the box, but nothing typed there gets anywhere.
    if (box.isEmpty()) where = "read";
  }
  const shown = () => ({
    news: visits.news(),
    asked: answering.texts(),
    awaySince: machine.awaySince(),
    stopped: running.stopped(),
  });

  const stops = [
    handle.subscribe(look),
    client.overview.subscribe(look),
    handle.models.subscribe(dataCame),
    clock.later(LOADING_AFTER_MS, dataCame),
  ];
  look();
  void loadReferences().then(dataCame);

  const finding = createFinding(desk, options.find);
  const { leaveMode } = finding;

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
    ...(options.place && { place: options.place }),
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
    pasteImage: () => pasteImage(desk),
    editOutside: editOutside(app, box),
    dictation: () => ({
      environmentId: ref.environmentId,
      projectId: app.rowOf(ref)?.projectId ?? null,
      put: (text) => {
        if (isLeft) {
          toDraft(app, ref, text);
          return;
        }
        if (box.mode()?.kind === "find") leaveMode("write");
        else if (where === "read") go("write");
        box.change(withSpoken(box.line(), text));
        app.say("Written into your message. Nothing is sent yet.");
      },
    }),
    title: () => titleOf(desk),
    places: () => {
      arrive();
      return CONVERSATION_PLACES[where];
    },
    hints: () => hintsOf(desk, acts(), suggesting.open() ? suggesting.enterWords() : null),
    status: (width) => {
      return statusOf(desk, sending, {
        width,
        backAt: machine.backAt(),
        // Without a rule under the title there is no other place that says it.
        above: isSmall ? view.above() : 0,
      });
    },
    corner: () => {
      const phase = host()?.phase;
      return away() && phase !== "connecting" ? [inked("offline", "woke", { bold: true })] : null;
    },
    marked: () => kindsOf(desk, acts()),
    ticking: () => {
      const { running: works, entries, setup } = handle.get();
      return (
        works ||
        setup?.state === "running" ||
        entries.some((entry) => entry.kind === "fold" && (entry.agents?.active ?? 0) > 0)
      );
    },
    drawn: () => {
      const { upTo, loading } = handle.get();
      if (!known || loading || upTo === 0 || !view.endWasDrawn()) return;
      visits.drawn(handle.get());
      handle.seen(upTo);
    },
    opened: () => {
      arrive();
      // Whoever opens a thread wants to answer or to write, also where they were reading before.
      if (box.mode() !== null || readsOnly(desk) !== null) return;
      go(requests.current() !== null && box.isEmpty() ? "request" : "write");
    },
    shown: () => {
      arrive();
      edit.tell();
      // Another window in front for a while is leaving too. A glance aside is not.
      if (visits.shown()) look();
    },
    hidden: () => {
      visits.leave();
      if (isElsewhere()) wentAway = true;
      handle.hidden();
    },
    body: (surface, { focused, small }) => {
      if (app.page().places().includes("list")) wentAway = true;
      else arrive();
      const thread = handle.get();
      const { width, height } = surface;
      isSmall = small;
      if (thread.entries.length === 0) {
        view.nothingDrawn();
        if (!thread.loading) surface.text(3, 1, "Nothing was said here yet.", QUIET);
        else if (away() && clock.now() - opened >= LOADING_AFTER_MS)
          // Only what was open before is kept on this computer.
          paragraph(
            `This thread is not saved here yet. It comes when ${host()?.label ?? "its machine"} is back.`,
            surface.width - 4,
            { style: QUIET },
          ).forEach((line, index) => surface.line(1 + index, line));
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
    line: () => {
      const secret = where === "request" ? requests.line() : null;
      if (secret !== null) return { ...secret, focused: true, focus: redraw };
      return {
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
      };
    },
    dock: () =>
      suggesting.dock() ??
      requests.dock(
        where === "request" && app.page() === page && app.isFree(),
        where === "write" && !box.isEmpty(),
      ),
    before: (event) => before(event),
    event: (event) => {
      if (event.type === "key" && where === "read" && !event.ctrl && !event.alt) {
        const key = (["y", "n"] as const).find((letter) => letter === event.key);
        if (key === undefined || requests.decisionFor(key) === null) return false;
        const reason = readsOnly(desk);
        if (reason === null) app.say(`Tab first, then ${key}.`);
        else app.fail(reason);
        return true;
      }
      if (event.type !== "paste") return false;
      if (where === "request" && requests.paste(event)) return true;
      go("write");
      box.paste(event.text);
      pastedKey.look(event.text);
      return true;
    },
    back: () => {
      if (where === "read") {
        if (handle.get().parent === null) wentAway = true;
        return false;
      }
      if (finding.leave()) return true;
      if (box.mode() !== null) leaveMode("read");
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
        else finding.start();
      },
      other: () => {
        if (box.mode() !== null) {
          leaveMode("read");
          return;
        }
        const waiting = requests.current() !== null && readsOnly(desk) === null;
        const since = changed;
        changed = null;
        // "Tab write instead" was meant for the box, and the cursor is there by now. Out of it letters would be commands.
        if (where === "write" && since?.to === "free") return;
        if (where === "read" && since?.to === "asked" && clock.now() - since.at < READ_HINT_MS) {
          go("write");
          return;
        }
        if (waiting) requests.noticed();
        if (where === "write") go(waiting ? "request" : "read");
        else {
          if (where === "request") leftSecret = requests.current()?.kind === "secret";
          go(where === "read" && waiting ? "request" : "write");
        }
      },
      copy: () => {
        const { copy } = acts();
        if (copy) copy.run();
        else app.say("There is no text to copy here.");
      },
    },
    stop: running.stop,
    goOn: running.goOn,
    carries: () => {
      const { model, runtimeMode } = handle.get().settings;
      return model.model === "" ? null : { model, runtimeMode };
    },
    options: () => threadOptions(app, handle, ref),
    close: () => {
      isLeft = true;
      visits.leave();
      for (const stop of stops) stop();
      finding.close();
      suggesting.close();
      agents.close();
      children.close();
      running.close();
      commands.close();
      box.close();
      handle.close();
    },
  };
  isShown = () => app.page() === page;

  const before = (event: TerminalEvent): boolean => {
    arrive();
    // From now on somebody is here, and nothing moves under their hands.
    visits.isHere();
    touched = true;
    if (event.type === "paste" || (event.type === "key" && event.key !== "tab")) changed = null;
    if (where === "request")
      return event.type === "key" ? requests.key(event) : requests.paste(event);
    if (where !== "write") return false;
    if (event.type === "paste") {
      if (box.mode()?.kind === "find") return false;
      box.paste(event.text);
      pastedKey.look(event.text);
      suggesting.follow();
      return true;
    }
    if (event.type !== "key") return false;
    return boxKey(desk, event) || suggesting.key(event);
  };
  return page;
};
