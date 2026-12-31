/** The conversation: what was said and done above, and the box that sends below it. */
import { fromText, isEmpty } from "../../ui/editor/document.ts";
import { inked } from "../../ui/blocks/text.ts";
import { mayNot } from "../rights.ts";
import { browse } from "../browse.ts";
import { loadReferences } from "../files/named.ts";
import { createAgents } from "./agents.ts";
import { secretsOf } from "../secrets/ask.ts";
import { openDiff } from "../diff/open.ts";
import { createBody, LOADING_AFTER_MS } from "./body.ts";
import { createBox } from "./box.ts";
import { createKept, isStillComing, openFileAnswer } from "./kept.ts";
import { createChildren } from "./children.ts";
import { createCommands } from "./commands.ts";
import { createFacts, threadOptions } from "./facts.ts";
import { createFind } from "./find.ts";
import { actsOf, removeQueued } from "./marked.ts";
import { createOpens } from "./opens.ts";
import { editOutside, takeBack } from "./outside.ts";
import { createPictures } from "./pictures.ts";
import { createRefused } from "./refused.ts";
import { createHistory } from "./history.ts";
import { createMoves } from "./moves.ts";
import { createPlace } from "./place.ts";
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
import { isShortAnswer } from "./yes.ts";
import { createFinding } from "./finding.ts";
import { smallerIn } from "./file-pieces.ts";
import { createFileWatch } from "./pasted-files.ts";
import { createKeyWatch } from "./pasted-key.ts";
import { createAnswering } from "./answering.ts";
import { readsOnly } from "./moved.ts";
import { toDraft, withSpoken } from "../voice/spoken.ts";
import { createRunning, lastTurn } from "./running.ts";
import { createMachine } from "./machine.ts";
import { createTurnChanges } from "./turn-changes.ts";
import { createVisits } from "./visits.ts";

const OPENING_MS = 2_000;
/** Words typed at a request end with Enter, and whoever typed them may not have seen where they went. */
const MOVED_MS = 1_000;
const OTHER_DRAFT =
  "Another window left a draft here too. It is put aside, ^S in an empty box brings it back.";
export const createConversation: CreateConversation = (app, ref, options) => {
  const { client, clock } = app;
  const handle = client.open(ref);
  if (app.settings().backgroundUpdates === "folded") handle.foldUpdates(true);
  const redraw = () => app.redraw();
  const dataCame = () => app.redraw("data");
  const opened = clock.now();
  const place = createPlace();
  const statusAtOpen = app.rowOf(ref)?.status;
  const waitedAtOpen = statusAtOpen === "approval" || statusAtOpen === "input";

  const row = () => app.rowOf(ref);
  const machine = createMachine(app, ref, dataCame);
  const { host, away } = machine;
  const reader = createReader(() => {
    history.load();
    redraw();
  }, clock.now);
  const history = createHistory(app, handle, () => reader);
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
  let isShown = () => false;
  const box = createBox(handle.draft, {
    changed: redraw,
    fail: app.fail,
    size: () => smallerIn(app),
    beforeFiles: () => {
      if (openFileAnswer(desk, handleOf, "new")) go("write");
    },
    pasted: (text) => pastedFiles.pasted(text),
    typed: (text) => {
      begins(text !== "" && place.begunBefore);
      if (text === "") {
        // An empty box is where somebody would type it next.
        toSecret();
      }
    },
  });
  const kept = createKept(handle.formBox());
  /** Whether the text in the box was there before the request, now and when the thread is opened again. */
  const begins = (isBefore: boolean) => {
    place.begunBefore = isBefore;
    const request = requests.current();
    // Until what waits is here, nobody knows whether the text belongs to it.
    if (request !== null || !isStillComing(desk))
      kept.typedAt(isBefore || box.isEmpty() ? null : request);
  };
  /** An answer goes with its request, so that no "y" allows what comes next. A sentence stays, as a message. */
  const dropAnswer = (wasOne: boolean) => {
    const text = box.text().trim();
    if (box.mode() !== null || box.files().length > 0 || !kept.isOfAnother(requests.current()))
      return;
    if (!wasOne && !isShortAnswer(text)) return;
    box.clear();
    if (isShown()) app.say(`The request is gone, so “${text}” was taken out of the box.`, true);
  };
  const answering = createAnswering({
    kept,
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
      place.movedAt = clock.now();
      box.put(fromText(text));
      suggesting.follow();
    },
  });
  const { requests, handleOf } = answering;
  const view = createView({
    app,
    handle,
    opens,
    agents,
    pictures,
    refused,
    ref,
    isReading: () => place.where === "read" && isShown(),
  });

  let isLeft = false;
  /** What the machine was told that somebody has seen. */
  let seenUpTo = 0;
  const go = (next: Where) => {
    if (next === "request" && box.mode() === null) begins(false);
    place.where = next;
    if (next === "write") openFileAnswer(desk, handleOf, "left");
    redraw();
  };
  /** The one request that takes the cursor by itself: otherwise a password is typed where everybody can read it. */
  const toSecret = () => {
    if (requests.current()?.kind !== "secret" || place.leftSecret) return;
    if (place.where === "write" && box.mode() === null && box.isEmpty()) go("request");
  };
  const pastedKey = createKeyWatch(box, () => {
    // Ctrl+K knows only what the machine takes once it has been asked.
    secretsOf(app, ref.environmentId);
    dataCame();
  });
  const pastedFiles = createFileWatch(box, {
    isElsewhere: () => desk.host()?.local === false,
    changed: redraw,
  });
  const desk: Desk = {
    pastedKey,
    pastedFiles,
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
    holdsBack: () => requests.current()?.kind === "secret" && place.where === "write",
    where: () => place.where,
    go,
    row,
    host,
    away,
    begunBefore: () => place.begunBefore,
    justMoved: () => {
      const isJust = clock.now() - place.movedAt < MOVED_MS;
      place.movedAt = -Infinity;
      return isJust;
    },
    ...createFacts(app, handle, {
      current: requests.current,
      updatedAt: () => row()?.updatedAt,
      cameAt: answering.cameAt,
      changed: dataCame,
    }),
  };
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
    failed: (sent, message) => sending.failed(sent, message),
  });
  const sending = createSending(desk, commands);
  const suggesting = createSuggesting({
    box,
    start: () => client.suggest(ref),
    isAsked: () => requests.current() !== null,
    submit: () => sending.submit("enter"),
    redraw,
  });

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
    if (!place.wentAway || app.page() !== page) return;
    place.wentAway = false;
    if (box.mode() !== null) return;
    go(requests.current() !== null && box.isEmpty() ? "request" : "write");
    if (visits.back()) look();
  };

  const look = () => {
    const thread = handle.get();
    const before = requests.current();
    const wasAnswer = before !== null && !box.isEmpty() && sending.isAnswer();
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
    answering.take(place.hasEntries);
    const now = requests.current();
    const isFirst = !place.hasEntries && !thread.loading && thread.entries.length > 0;
    if (box.mode()?.kind === "answer" && now?.id !== before?.id) {
      const words = box.text();
      box.leave();
      box.clear();
      if (words !== "") box.put(fromText(words));
    }
    if (!thread.loading && thread.entries.length > 0) {
      if (!place.hasEntries) {
        place.hasEntries = true;
        if (thread.parent?.readOnly) {
          running.belongsTo(client.agents(thread.parent.ref));
          // It takes no messages, so there is nothing to write here.
          if (box.isEmpty() && place.where === "write") place.where = "read";
        }
        // Opened while something waits: that is what the keys are for. Later it never takes them.
        if (readsOnly(desk) !== null) lookOnly();
        else if (now !== null && box.isEmpty() && place.where === "write") go("request");
      } else if (!place.touched && place.where !== "read" && readsOnly(desk) !== null) lookOnly();
      else if (
        // What waits can come a moment after the thread. Until a key was pressed that is still the opening.
        before === null &&
        now !== null &&
        !place.touched &&
        // Only what already waited then. Whoever sits in the thread keeps the cursor.
        waitedAtOpen &&
        clock.now() - opened < OPENING_MS &&
        box.isEmpty() &&
        place.where === "write"
      )
        go("request");
      if (!options.find) visits.look(thread);
    }
    if (now?.kind === "plan" && before?.id !== now.id) opens.setLevel(now.id, 2);
    if (now?.id !== before?.id) sending.requestTurned();
    if (now?.id !== before?.id || (isFirst && !isStillComing(desk))) dropAnswer(wasAnswer);
    if (now?.id !== before?.id && now !== null && place.where !== "request")
      begins(!box.isEmpty() && box.mode() === null && !kept.of(now).words);
    if (now?.id !== before?.id) place.leftSecret = false;
    if ((now === null) !== (before === null))
      place.requestTurned = { to: now === null ? "free" : "asked", at: clock.now() };
    // The secret had taken the cursor by itself, so what follows it does not get it.
    const wasSecret = before?.kind === "secret" && now?.kind !== "secret";
    if (place.where === "request" && (now === null || wasSecret)) place.where = "write";
    // What was typed belongs to no request that waits now.
    if (edit.follow()) begins(true);
    if (isFirst)
      void takeBack(desk).then((isBack) => {
        if (isBack) begins(true);
      });
    toSecret();
    machine.look();
    running.look();
    const marked = place.where === "read" ? reader.marked() : null;
    opens.tend(thread, marked && "entry" in marked ? marked.entry : null);
    if (place.hasEntries) lookAtChanges();
    dataCame();
  };
  function lookOnly(): void {
    // Tab still leads into the box, but nothing typed there gets anywhere.
    if (box.isEmpty()) place.where = "read";
  }
  /** What a window left that has ended. A second draft of the same thread never stays there without a word. */
  function takeOver(): void {
    const wasEmpty = box.isEmpty();
    handle.draft.takeOver();
    handle.formBox().takeOver();
    requests.takeOver();
    const request = requests.current();
    if (wasEmpty && !box.isEmpty() && request !== null) begins(!kept.of(request).words);
    if (!box.isEmpty() && client.stashOthers(handle.draft, ref.environmentId) > 0)
      app.say(OTHER_DRAFT, true);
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

  const finding = createFinding(desk, options.find, () => place.touched);
  const { leaveMode } = finding;

  const openInBrowser = () => {
    const marked = place.where === "read" ? reader.marked() : null;
    if (marked?.kind === "attachment") pictures.view(marked.file);
    else browse(app, handle.get().webUrl);
  };
  const acts = () =>
    actsOf(desk, place.where === "read" ? reader.marked() : null, {
      browse: openInBrowser,
      openChanges: ({ entry }) => void openDiff(app, ref, { kind: "turn", runId: entry.runId }),
    });
  const markedTurn = () => {
    const marked = reader.marked();
    if (marked === null) return null;
    if (marked.kind === "agents") return marked.agents[0]?.runId ?? null;
    return "entry" in marked ? marked.entry.runId : null;
  };

  const moves = createMoves(desk, place, { finding, history, suggesting, visits, acts, arrive });
  const body = createBody(desk, place, {
    view,
    opened,
    shown,
    acts,
    leaveMode,
    arrive,
    hasDock: () => page.dock?.() != null,
  });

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
    sendQueued: sending.sendQueued,
    acts,
    openAll: {
      isOpen: () => opens.isTurnOpen(handle.get().entries, markedTurn()),
      run: () => opens.toggleTurn(markedTurn()),
    },
    markedItem: () => reader.marked(),
    desk,
    openInBrowser,
    editOutside: () => editOutside(desk),
    dictation: () => ({
      environmentId: ref.environmentId,
      projectId: app.rowOf(ref)?.projectId ?? null,
      put: (text) => {
        if (isLeft) {
          toDraft(app, ref, text);
          return;
        }
        if (box.mode()?.kind === "find") leaveMode("write");
        else if (place.where === "read") go("write");
        box.change(withSpoken(box.line(), text));
        app.say("Written into your message. Nothing is sent yet.");
      },
    }),
    words: () =>
      // From the list beside it Tab leads into the box wherever the keys were left here.
      (place.where !== "read" && app.page() === page) || readsOnly(desk) !== null
        ? null
        : {
            key: "tab",
            says: (quoted) => `Tab writes ${quoted}`,
            take: (text) => {
              go("write");
              const { document } = box.line();
              box.put(
                fromText(isEmpty(document) || document.text.endsWith(" ") ? text : ` ${text}`),
              );
              suggesting.follow();
            },
          },
    title: () => titleOf(desk),
    places: () => {
      arrive();
      return CONVERSATION_PLACES[place.where];
    },
    hints: () => hintsOf(desk, acts(), suggesting.open() ? suggesting.enterWords() : null),
    status: (width) => {
      return statusOf(desk, sending, {
        width,
        backAt: machine.backAt(),
        // Without a rule under the title there is no other place that says it.
        above: place.isSmall ? view.above() : 0,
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
      history.drawn();
      const { upTo, loading } = handle.get();
      if (!place.hasEntries || loading || upTo === 0 || !view.endWasDrawn()) return;
      visits.drawn(handle.get());
      // A thread at work is drawn every second. The same news needs saying once.
      if (upTo === seenUpTo) return;
      seenUpTo = upTo;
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
      takeOver();
      edit.tell();
      // Another window in front for a while is leaving too. A glance aside is not.
      if (visits.shown()) look();
    },
    hidden: () => {
      visits.leave();
      if (isElsewhere()) place.wentAway = true;
      seenUpTo = 0;
      handle.hidden();
    },
    line: () => {
      const secret = place.where === "request" ? requests.line() : null;
      if (secret !== null) return { ...secret, focused: true, focus: redraw };
      return {
        state: box.line(),
        sends: box.mode() === null ? "sends this" : undefined,
        placeholder: placeholderOf(desk),
        // From the list Tab leads to where the page was left.
        idle: placeholderOf(
          desk,
          app.page() === page && place.where === "request" ? "request" : "read",
        ),
        focused: place.where === "write",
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
        place.where === "request" && app.page() === page && app.isFree(),
        place.where === "write" && !box.isEmpty(),
      ),
    ...moves,
    body,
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

  return page;
};
