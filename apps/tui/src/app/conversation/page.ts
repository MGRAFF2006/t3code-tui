/** The conversation: what was said and done above, and the box that sends below it. */
import type { Agents } from "../../client/areas/agents/types.ts";
import type { TerminalEvent } from "../../term/types.ts";
import { createLine } from "../../ui/blocks/line.ts";
import { inked, QUIET } from "../../ui/blocks/text.ts";
import { createDiff } from "../../ui/text/diff.ts";
import type { Block } from "../../ui/types.ts";
import { fromText } from "../../ui/editor/document.ts";
import { type ArrangeOptions, waits } from "./arrange.ts";
import { clipboardImage } from "./attach.ts";
import { count } from "../format.ts";
import { browse } from "../browse.ts";
import { loadReferences } from "../files/named.ts";
import { createAgents } from "./agents.ts";
import { openDiff } from "../diff/open.ts";
import { createBox } from "./box.ts";
import { createChildren } from "./children.ts";
import { createCommands } from "./commands.ts";
import { createFacts, threadOptions } from "./facts.ts";
import { openHit } from "./hit.ts";
import { createFind } from "./find.ts";
import { actsOf, editQueued } from "./marked.ts";
import { isUnknown, lookAtFiles } from "./guest.ts";
import { PERMISSIONS } from "../options/groups.ts";
import { createOpens } from "./opens.ts";
import { editOutside } from "./outside.ts";
import { createPictures } from "./pictures.ts";
import { createRefused } from "./refused.ts";
import { createReader } from "./reader.ts";
import { type Asked, createRequests, type Decision } from "./request.ts";
import { createSending } from "./sending.ts";
import { hintsOf, placeholderOf, statusOf, suggested } from "./status.ts";
import { createSuggesting } from "./suggestions.ts";
import {
  type Conversation,
  CONVERSATION_PLACES,
  type CreateConversation,
  type Desk,
  type Where,
} from "./types.ts";
import { createView } from "./view.ts";
import { createVisits } from "./visits.ts";

const OPENING_MS = 2_000;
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
  /** When this page first saw the machine gone, if the client does not know better. */
  let goneAt: number | null = null;
  let known = false;
  let wentAway = false;
  let touched = false;
  /** When each request came on the screen. `live`: the thread was already open. */
  const arrivals = new Map<string, { readonly at: number; readonly live: boolean }>();
  /** Knows how to stop this thread when it is an agent the provider runs by itself. */
  let siblings: Agents | null = null;
  const statusAtOpen = app.rowOf(ref)?.status;
  const waitedAtOpen = statusAtOpen === "approval" || statusAtOpen === "input";
  /** Tab left the field of a secret for the box, so an empty box is meant. */
  let leftSecret = false;
  let stopped: ArrangeOptions["stopped"] = null;
  let searched: ReturnType<typeof handle.get>["entries"] = [];

  const row = () => app.rowOf(ref);
  const host = () =>
    app.overview().hosts.find((each) => each.environmentId === ref.environmentId) ?? null;
  const away = () => {
    const now = host();
    return now !== null && now.phase !== "connected";
  };

  const awaySince = () => {
    if (!away()) {
      goneAt = null;
      return null;
    }
    goneAt ??= clock.now();
    return host()?.lastContact ?? goneAt;
  };

  const reader = createReader(() => {
    loadEarlier();
    redraw();
  });
  const visits = createVisits({ client, ref, now: clock.now, reader });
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
  const lastTurn = () => handle.get().entries.findLast((entry) => !waits(entry))?.runId ?? null;
  const refused = createRefused(lastTurn);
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
  const handleOf = (request: { readonly id: string }) => children.of(request.id)?.handle ?? handle;
  /** Another window of the same person, or the browser, can be faster. */
  const unlessAnswered = async (
    request: { readonly id: string },
    work: () => ReturnType<typeof handle.decide>,
  ): ReturnType<typeof handle.decide> => {
    const from = handleOf(request);
    const result = await work();
    const { requests: open, guests = [] } = from.get();
    const isGone = ![...open, ...guests].some(({ id }) => id === request.id);
    return !result.ok &&
      (isGone || result.message.includes(request.id) || /already answered/iu.test(result.message))
      ? { ok: false, message: "Already answered in another window." }
      : result;
  };
  const appearedAt = (id: string) => arrivals.get(id)?.at ?? clock.now();
  const changes = new Map<string, Block | "loading" | null>();
  const readChange = (request: Asked) => {
    if (request.kind !== "approval" || request.about !== "file-change" || changes.has(request.id))
      return;
    changes.set(request.id, "loading");
    void handleOf(request)
      .proposedChange(request.id)
      .then((found) => {
        const patch = found.ok ? found.patch : null;
        changes.set(
          request.id,
          patch === null ? null : createDiff(request.id, patch, { split: false }),
        );
        dataCame();
      });
  };
  const requests = createRequests({
    change: ({ id }) => changes.get(id) ?? null,
    from: ({ id }) => children.of(id)?.label ?? null,
    now: clock.now,
    later: clock.later,
    redraw,
    fail: app.fail,
    closed: () =>
      away()
        ? `${host()?.label ?? "The machine"} is not connected. This can be answered when it is back.`
        : null,
    decide: async (request, decision) => {
      const isChild = children.of(request.id) !== null;
      const done = await app.act(
        () => unlessAnswered(request, () => handleOf(request).decide(request.id, decision.id)),
        {
          say: saidAs(decision),
          busy: ANSWERING,
        },
      );
      if (done && decision.id === "decline" && !isChild)
        refused.add(request, "", appearedAt(request.id));
      return done;
    },
    answer: (request, answers) =>
      app.act(() => unlessAnswered(request, () => handleOf(request).answer(request.id, answers)), {
        say: "Answered.",
        busy: ANSWERING,
      }),
    guest: (request, answer) =>
      app.act(
        () =>
          unlessAnswered(request, () =>
            answer === "send" ? handle.sendGuest(request.id) : handle.dismissGuest(request.id),
          ),
        {
          say: answer === "send" ? `Sent with ${request.name}'s name.` : "Dismissed.",
          busy: ANSWERING,
        },
      ),
    lookAtFiles: ({ attachments }) => lookAtFiles(app, attachments, pictures.view),
    permissions: () => {
      const { runtimeMode } = handle.get().settings;
      return { words: PERMISSIONS[runtimeMode], asks: runtimeMode === "approval-required" };
    },
    browse: () => browse(app, handle.get().webUrl),
    secret: (request, values) =>
      app.act(
        () =>
          values === null
            ? handleOf(request).declineSecret(request.id)
            : handleOf(request).answerSecret(request.id, values),
        {
          say: values === null ? "Declined." : "Sent. It is stored nowhere here.",
          busy: ANSWERING,
        },
      ),
    report: (request, answer) =>
      app.act(() => handleOf(request).answerFeedback(request.id, answer), {
        say: answer === "decline" ? "Nothing was sent." : "Sent to the T3 team.",
        busy: ANSWERING,
      }),
    dismiss: (request) =>
      app.act(() => unlessAnswered(request, () => handleOf(request).dismiss(request.id)), {
        say: "Dismissed.",
        busy: ANSWERING,
      }),
    implement: async (plan, at) => {
      const before = handle.get().settings.interactionMode;
      const work = async () => {
        // Otherwise the thread would plan again instead of doing it.
        if (at === "here" && before === "plan") {
          const built = await handle.setInteractionMode("default");
          if (!built.ok) return built;
        }
        const started = await handle.implementPlan(plan.planId, at);
        if (!started.ok && at === "here" && before === "plan")
          await handle.setInteractionMode("plan");
        return started;
      };
      const started = await app.busy("Starting", work());
      if (!started.ok) app.fail(started.message);
      else if (at === "new thread") app.openThread(started.ref);
      else reader.toEnd();
      return started.ok;
    },
  });
  const view = createView({ app, handle, opens, agents, pictures, refused, ref });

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
    refused,
    appearedAt,
    askedBy: () => {
      const now = requests.current();
      return now && children.of(now.id);
    },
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
      cameAt: (id) => {
        const came = arrivals.get(id);
        return came?.live ? came.at : null;
      },
      changed: dataCame,
    }),
  };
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

  const asked = (): ReadonlyArray<Asked> => {
    const thread = handle.get();
    const guests = thread.guests ?? [];
    // A secret comes first: whoever sees the word starts to type.
    const all = [...thread.requests, ...children.requests()].toSorted(
      (one, other) => Number(other.kind === "secret") - Number(one.kind === "secret"),
    );
    if (all.length > 0 || thread.running || row()?.planReady !== true) return [...all, ...guests];
    const plan = thread.entries.findLast((entry) => entry.kind === "plan");
    return plan?.kind === "plan"
      ? [{ kind: "plan", id: plan.key, planId: plan.planId, title: plan.title }, ...guests]
      : guests;
  };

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
    const all = asked();
    for (const { id } of all)
      if (!arrivals.has(id)) arrivals.set(id, { at: clock.now(), live: known });
    requests.update(all);
    all.forEach(readChange);
    const now = requests.current();
    if (box.mode()?.kind === "answer" && now?.id !== before?.id) box.leave();
    if (!thread.loading && thread.entries.length > 0) {
      if (!known) {
        known = true;
        if (thread.parent?.readOnly) {
          siblings = client.agents(thread.parent.ref);
          // It takes no messages, so there is nothing to write here.
          if (box.isEmpty() && where === "write") where = "read";
        }
        // Opened while something waits: that is what the keys are for. Later it never takes them.
        if (now !== null && box.isEmpty() && where === "write") go("request");
      } else if (
        // What a subagent asks comes a moment after the thread. Until a key was pressed that is still the opening.
        before === null &&
        now !== null &&
        !touched &&
        // Only what already waited then. Whoever sits in the thread keeps the cursor.
        waitedAtOpen &&
        children.of(now.id) !== null &&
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
    // The secret had taken the cursor by itself, so what follows it does not get it.
    const wasSecret = before?.kind === "secret" && now?.kind !== "secret";
    if (where === "request" && (now === null || wasSecret)) where = "write";
    toSecret();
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
          : request.kind === "approval"
            ? [request.detail ?? "", request.title, request.reason ?? ""].filter(Boolean)
            : isUnknown(request)
              ? []
              : [request.kind === "secret" ? request.label : request.title],
      );

  const shown = () => ({
    news: visits.news(),
    asked: requestTexts(),
    awaySince: awaySince(),
    stopped,
  });

  const stops = [
    handle.subscribe(look),
    client.overview.subscribe(look),
    handle.models.subscribe(dataCame),
    clock.later(LOADING_AFTER_MS, dataCame),
  ];
  look();
  void loadReferences().then(dataCame);

  let backTo: { readonly where: Where; readonly scroll: () => void } | null = null;
  const startFind = (text = "", at: string | null = null) => {
    backTo = { where, scroll: reader.keep() };
    const from = at ?? reader.marked()?.key ?? null;
    box.enter({ kind: "find", key: "find" }, createLine({ text }));
    find.start(from);
    where = "write";
    find.set(text);
  };
  const leaveMode = (to: Where) => {
    find.stop();
    const mode = box.mode();
    const isEdit = mode?.kind === "queued" || mode?.kind === "from";
    const text = box.text();
    const isLost = isEdit && !box.isUnchanged() && text !== mode.text;
    box.leave();
    go(to);
    if (!isLost) return;
    app.undo.push(async () => {
      if (box.mode() !== null) return { ok: false, message: "Finish what is in the box first." };
      if (mode.kind === "queued") {
        const entry = handle.get().entries.find(({ key }) => key === mode.key);
        if (entry?.kind !== "queued")
          return { ok: false, message: "This message is on its way already." };
        editQueued(desk, { ...entry, text }, mode.back ?? "read");
      } else {
        box.enter({ ...mode, text });
        go("write");
      }
      // After the general words for an undo.
      clock.later(0, () => app.say("Here is your change again. It is not saved yet."));
      return { ok: true };
    });
    app.say("Your change was not saved. ^Z takes it up again.");
  };
  const stopHit = options.find
    ? openHit(handle, options.find, {
        show: (key, words) => {
          if (key !== null) reader.show(key);
          startFind(words, key);
        },
        fail: app.fail,
      })
    : () => {};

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
    places: () => {
      arrive();
      return CONVERSATION_PLACES[where];
    },
    hints: () => hintsOf(desk, acts(), suggesting.open() ? suggesting.enterWords() : null),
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
      const { running, entries, setup } = handle.get();
      return (
        running ||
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
    shown: () => {
      arrive();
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
        app.say(`Tab first, then ${key}.`);
        return true;
      }
      if (event.type !== "paste") return false;
      if (where === "request" && requests.paste(event)) return true;
      go("write");
      box.paste(event.text);
      return true;
    },
    back: () => {
      if (where === "read") {
        if (handle.get().parent === null) wentAway = true;
        return false;
      }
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
    stop: () => {
      const { running, runningSince, background, setup } = handle.get();
      if (setup?.canCancel)
        return {
          name: "Cancel the setup",
          still: () => handle.get().setup?.canCancel === true,
          run: () => void app.act(handle.cancelSetup, { say: "Cancelled." }),
        };
      if (!running && background.length > 0)
        return {
          name: `Stop ${background.length === 1 ? background[0]!.label : "the work in the background"}`,
          still: () => !handle.get().running && handle.get().background.length > 0,
          run: () => void app.act(() => handle.interrupt(), { say: "Stopped." }),
        };
      const self = siblings
        ?.get()
        .agents.find(({ thread, canStop }) => canStop && thread?.threadId === ref.threadId);
      if (self)
        return {
          name: `Stop “${self.label}”`,
          still: () =>
            siblings?.get().agents.some(({ key, canStop }) => canStop && key === self.key) === true,
          run: () => void app.act(async () => siblings!.stop(self.key), { say: "Stopped." }),
        };
      if (!running) return null;
      const queued = handle.get().entries.filter(({ kind }) => kind === "queued").length;
      const what =
        handle.get().parent === null ? "this turn" : `“${row()?.title ?? handle.get().title}”`;
      return {
        name: `Stop ${what}${queued > 0 ? ` and pause ${count(queued, "queued message")}` : ""}`,
        // Another turn may have begun meanwhile, and nobody asked to stop that one.
        still: () => handle.get().running && handle.get().runningSince === runningSince,
        run: () => {
          const runId = lastTurn();
          void app
            .act(() => handle.interrupt(), { say: "Stopped." })
            .then((done) => {
              if (done) stopped = { runId, from: runningSince, to: clock.now() };
            });
        },
      };
    },
    goOn: () => {
      const machine = host();
      if (machine && away() && !machine.signIn)
        return { words: "try now", run: () => client.retry(machine.environmentId) };
      const failed = box.failedUploads();
      if (failed !== null) return { words: "upload again", run: failed.retry };
      const { resumable, setup, canRetryTurn } = handle.get();
      if (setup?.canRetry)
        return {
          words: "set up again",
          run: () => void app.act(handle.retrySetup, { say: "Setting up again." }),
        };
      if (resumable === null && canRetryTurn)
        return {
          words: "try again",
          run: () => void app.act(handle.retryTurn, { say: "Sent once more." }),
        };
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
    options: () => threadOptions(app, handle),
    close: () => {
      visits.leave();
      for (const stop of stops) stop();
      stopHit();
      suggesting.close();
      agents.close();
      children.close();
      siblings?.close();
      commands.close();
      box.close();
      handle.close();
    },
  };

  const before = (event: TerminalEvent): boolean => {
    arrive();
    // From now on somebody is here, and nothing moves under their hands.
    visits.isHere();
    touched = true;
    if (where === "request")
      return event.type === "key" ? requests.key(event) : requests.paste(event);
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
    const next = suggested(desk);
    if (next !== null && !event.ctrl && !event.alt) {
      if (event.key === "right") {
        box.put(fromText(next));
        return true;
      }
      if (event.key === "backspace") {
        handle.dismissSuggestedPrompt();
        return true;
      }
    }
    if (event.key === "up" && !event.shift && !event.ctrl) {
      const mode = box.mode();
      const waiting = handle.get().entries.filter((entry) => entry.kind === "queued");
      // Up goes through what still waits first, then through what was sent.
      if (mode === null && box.isEmpty() && waiting.length > 0) {
        editQueued(desk, waiting.at(-1)!, "write");
        return true;
      }
      if (mode?.kind === "queued" && mode.back === "write" && box.isUnchanged()) {
        const older = waiting[waiting.findIndex(({ key }) => key === mode.key) - 1];
        box.leave();
        if (older) {
          editQueued(desk, older, "write");
          return true;
        }
      }
    }
    if (event.key === "up" && box.mode() === null)
      box.offerSent(
        handle
          .get()
          .entries.flatMap((entry) =>
            (entry.kind === "message" && entry.from === "you") || entry.kind === "unconfirmed"
              ? [entry.text]
              : [],
          ),
      );
    return suggesting.key(event);
  };
  return page;
};
