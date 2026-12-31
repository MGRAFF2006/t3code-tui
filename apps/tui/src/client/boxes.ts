/** Threads and areas as the interface uses them: the worker's state, and the box that stays with the keyboard. */
// oxlint-disable effecttsgo/crypto-random-uuid -- runs before the Effect runtime exists
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { getTerminalLabel, nextTerminalId } from "@t3tools/shared/terminalLabels";
import type { Agents, AgentState } from "./areas/agents/types.ts";
import type { Diff, DiffState } from "./areas/diffs/types.ts";
import type { Git, GitState } from "./areas/git/types.ts";
import type { StartedFromPlan } from "./areas/rewind/types.ts";
import type { Clone, CloneState } from "./areas/clone/types.ts";
import { emptyThread } from "./empty-thread.ts";
import { forward } from "./worker/forward.ts";
import type { Search, SearchState } from "./areas/search/types.ts";
import type { Suggester, Suggestions } from "./areas/suggest/types.ts";
import type { Terminal, TerminalList, TerminalState } from "./areas/terminals/types.ts";
import {
  answerDraft,
  type Drafts,
  formDraft,
  leftDraft,
  queuedDraft,
  threadDraft,
} from "./drafts.ts";
import type {
  NewThreadDefaults,
  Delivery,
  Draft,
  Result,
  SendResult,
  T3Client,
  ThreadHandle,
  ThreadRef,
  ThreadRow,
} from "./types.ts";
import type { Bridge } from "./worker/bridge.ts";
import type { MessageInput, Rewound } from "./worker/protocol.ts";

const NO_REPOSITORY_YET: GitState = {
  loading: true,
  problem: null,
  repository: false,
  branch: null,
  onDefaultBranch: false,
  tracked: false,
  asking: true,
  remote: false,
  ahead: 0,
  behind: 0,
  files: [],
  additions: 0,
  deletions: 0,
  pullRequest: null,
  next: { label: "Commit", does: null, hint: null },
  steps: [],
  confirm: {},
  running: null,
};
const NOT_EMPTY = "Send or clear what you typed first.";

/** What the worker needs to send the text of a box: its files, and an id that outlives the worker. */
export function messageFrom(draft: Draft, text: string): MessageInput {
  return {
    id: crypto.randomUUID(),
    text,
    attachments:
      draft.get() === text
        ? draft.attachments
            .get()
            .filter(({ at }) => at !== -1)
            .map(({ at: _, ...file }) => file)
        : [],
  };
}

/** How a message stands that was stored when the worker died: the next one sends it. */
export const storedAnswer = (id: string, delivery: Delivery) => ({
  ok: true as const,
  id,
  state: "waiting" as const,
  delivery,
});

/** Changes that Esc left while this program runs. Those of an earlier one are gone for good. */
const left = new Set<string>();
const emptied = (box: Draft) => {
  box.set("");
  for (const { id } of box.attachments.get()) box.detach(id);
};

export function openThread(
  bridge: Bridge,
  drafts: Drafts,
  ref: ThreadRef,
  row: ThreadRow | undefined,
): ThreadHandle {
  const watch = bridge.watch("thread", [ref], emptyThread(ref, row));
  const draft = drafts.open(threadDraft(ref.environmentId, ref.threadId));
  for (const key of drafts.keys.get())
    if (key.startsWith(leftDraft(ref, "")) && !left.has(key)) emptied(drafts.open(key));
  const isEmpty = () => draft.get() === "" && draft.attachments.get().length === 0;
  const act = (method: string, ...args: ReadonlyArray<unknown>) => watch.call<Result>(method, args);
  const send = (method: string, text: string, delivery: Delivery, extra: object) => {
    // The worker removes the draft in the same step on disk that stores the message, so it has to be there.
    drafts.flush();
    const message = messageFrom(draft, text);
    return watch.call<SendResult>(method, [{ ...message, ...extra }], {
      id: message.id,
      stored: storedAnswer(message.id, delivery),
    });
  };
  return {
    get: watch.get,
    subscribe: watch.subscribe,
    models: watch.models,
    draft,
    seen: (upTo) => void act("seen", upTo),
    hidden: () => void act("hidden"),
    toggle: (key) => void act("toggle", key),
    foldUpdates: (on) => {
      watch.again([ref, on]);
      void act("foldUpdates", on);
    },
    loadEarlier: () => act("loadEarlier"),
    images: (key) => watch.call("images", [key]),
    detail: (key) => watch.call("detail", [key], { otherwise: null }),
    proposedChange: (id) => watch.call("proposedChange", [id]),
    send: (text, delivery, { fresh } = { fresh: false }) =>
      send("send", text, delivery, { delivery, fresh }),
    redirect: (text, shown) => send("redirect", text, "send", { shown }),
    retryUnconfirmed: (id) => watch.call("retryUnconfirmed", [id]),
    discardUnconfirmed: (id) => act("discardUnconfirmed", id),
    interrupt: () => act("interrupt"),
    decide: (id, decision) => act("decide", id, decision),
    answer: async (id, answers) => {
      const answered = await act("answer", id, answers);
      if (answered.ok)
        for (const [questionId, { attachments }] of Object.entries(answers))
          if (attachments?.length) drafts.end(answerDraft(ref.environmentId, id, questionId));
      return answered;
    },
    dismiss: (id) => act("dismiss", id),
    editQueued: async (id, text, attachments) => {
      const edited = await act("editQueued", id, text, attachments);
      // The worker has the files now, and the message has the text.
      if (edited.ok) drafts.end(queuedDraft(ref, id));
      return edited;
    },
    answerBox: (id, questionId) => drafts.open(answerDraft(ref.environmentId, id, questionId)),
    formBox: () => drafts.open(formDraft(ref.environmentId, ref.threadId)),
    queuedBox: (id) => drafts.open(queuedDraft(ref, id)),
    editsLeft: () => {
      const start = queuedDraft(ref, "");
      return [...drafts.keys.get()].flatMap((key) =>
        key.startsWith(start) ? [decodeURIComponent(key.slice(start.length))] : [],
      );
    },
    leaveEdit: (id) => {
      const key = leftDraft(ref, id);
      emptied(drafts.open(key));
      left.add(key);
      drafts.swap(queuedDraft(ref, id), key);
    },
    bringEdit: (id) => {
      drafts.open(queuedDraft(ref, id));
      drafts.swap(leftDraft(ref, id), queuedDraft(ref, id));
    },
    takeEdit: (id) =>
      drafts.swap(threadDraft(ref.environmentId, ref.threadId), queuedDraft(ref, id)),
    cancelQueued: (id) => act("cancelQueued", id),
    sendQueuedNow: (id) => act("sendQueuedNow", id),
    moveQueued: (id, before) => act("moveQueued", id, before),
    resumeQueue: () => act("resumeQueue"),
    resume: () => act("resume"),
    setModel: (selection) => act("setModel", selection),
    setRuntimeMode: (mode) => act("setRuntimeMode", mode),
    setInteractionMode: (mode) => act("setInteractionMode", mode),
    linkPullRequest: (reference) => act("linkPullRequest", reference),
    unlinkPullRequest: (key) => act("unlinkPullRequest", key),
    watchPullRequest: (key, on) => act("watchPullRequest", key, on),
    linkIssue: (url) => act("linkIssue", url),
    unlinkIssue: (key) => act("unlinkIssue", key),
    reveal: (id) => act("reveal", id),
    canRewind: (id) => watch.call("canRewind", [id], { otherwise: null }),
    answerSecret: (id, values) => act("answerSecret", id, values),
    declineSecret: (id) => act("declineSecret", id),
    answerSecretFrom: (id, source, reference) => act("answerSecretFrom", id, source, reference),
    storeSecret: (name, from) => watch.call("storeSecret", [name, from]),
    sendGuest: (id) => act("sendGuest", id),
    dismissGuest: (id) => act("dismissGuest", id),
    answerFeedback: (id, answer) => act("answerFeedback", id, answer),
    retryTurn: () => watch.call("retryTurn", []),
    dismissSuggestedPrompt: () => void act("dismissSuggestedPrompt"),
    cancelSetup: () => act("cancelSetup"),
    retrySetup: () => act("retrySetup"),
    fork: (id) => watch.call("fork", [id]),
    mergeBack: () => watch.call("mergeBack", []),
    rewind: async (id, options) => {
      if (!isEmpty()) return { ok: false, message: NOT_EMPTY };
      const back = await watch.call<Rewound>("rewind", [id, options]);
      if (!back.ok) return back;
      // Whatever was typed while it went back stays; the old text would push it away.
      if (!isEmpty()) return { ok: true };
      draft.set(back.text);
      for (const file of back.files) {
        const attached = await draft.attach(file);
        if (!attached.ok) return attached;
      }
      return { ok: true };
    },
    implementPlan: (planId, where) => {
      const id = crypto.randomUUID();
      const threadId = where === "here" ? ref.threadId : (crypto.randomUUID() as ThreadId);
      return watch.call<StartedFromPlan>("implementPlan", [planId, where, { id, threadId }], {
        id,
        stored: {
          ...storedAnswer(id, "send"),
          ref: { environmentId: ref.environmentId, threadId },
        },
      });
    },
    close: () => {
      drafts.flush();
      watch.close();
    },
  };
}

/** Questions and actions the worker answers as they are. */
const PASSED_ON = [
  "loadOlder",
  "readPromptLink",
  "promptLink",
  "commits",
  "branches",
  "addProject",
  "createProject",
  "repositories",
  "addRepository",
  "removeRepository",
  "layoutCommands",
  "approveLayoutCommands",
  "worktrees",
  "removeWorktree",
  "moveThread",
  "findRepositories",
  "findFolders",
  "updateProject",
  "removeProject",
  "projectFromThread",
  "scratch",
  "settle",
  "undoSettle",
  "snooze",
  "markUnread",
  "markRead",
  "snoozeChoices",
  "rename",
  "connectLocal",
  "signInLocal",
  "pair",
  "listFolder",
  "findFiles",
  "searchText",
  "readFile",
  "readFileBytes",
  "writeFile",
  "editors",
  "openInEditor",
  "projectActions",
  "endTerminal",
  "sideChat",
  "issuePlaces",
  "issueTemplates",
  "createIssue",
  "fileAddress",
  "folderPath",
  "attachmentBytes",
  "handOffTargets",
  "handOff",
  "stopHandOff",
  "takeOver",
  "answerOffer",
  "renameMachine",
  "setMachineIcon",
  "attend",
  "watched",
  "canShare",
  "shareThread",
  "stopSharing",
  "sharedThreads",
  "archiveThread",
  "unarchiveThread",
  "deleteThread",
  "pin",
  "undoPin",
  "moveInList",
  "regenerateTitle",
  "autoSettle",
  "setGroup",
  "renameGroup",
  "colorGroup",
  "disbandGroup",
  "moveGroup",
  "suggestedScripts",
  "generatorPresets",
  "generatorModels",
  "registryAgents",
  "addRegistryAgent",
  "addCommandAgent",
  "agentKinds",
  "addAgent",
  "earlierSessions",
  "takeOverEarlier",
  "refreshPrices",
  "workflowDefinitions",
  "saveWorkflowDefinition",
  "removeWorkflowDefinition",
  "workflowRunsAbout",
  "setTags",
  "setTagFilter",
] as const satisfies ReadonlyArray<keyof T3Client>;

export const passedOn = (bridge: Bridge) =>
  Object.fromEntries(
    PASSED_ON.map((method) => [
      method,
      (...args: ReadonlyArray<unknown>) => bridge.call(method, args),
    ]),
  ) as unknown as Pick<T3Client, (typeof PASSED_ON)[number]>;

export const watchedAreas = (
  bridge: Bridge,
): Pick<
  T3Client,
  | "older"
  | "clone"
  | "search"
  | "suggest"
  | "diff"
  | "git"
  | "terminals"
  | "terminal"
  | "agents"
  | "modelsFor"
  | "newThreadDefaults"
> => {
  const older = bridge.watch("older", [], { count: 0, loading: false, problem: null });
  const terminals = bridge.watch<"terminals", TerminalList>("terminals", [], { terminals: [] });
  const models = new Map<string, ReturnType<T3Client["modelsFor"]>>();
  const defaults = new Map<string, ReturnType<T3Client["newThreadDefaults"]>>();
  return {
    older: { get: older.get, subscribe: older.subscribe },
    newThreadDefaults: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      let known = defaults.get(key);
      if (known === undefined) {
        const watch = bridge.watch("newThreadDefaults", [environmentId, projectId], {
          value: null as NewThreadDefaults | null,
        });
        known = { get: () => watch.get().value, subscribe: watch.subscribe };
        defaults.set(key, known);
      }
      return known;
    },
    modelsFor: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      let known = models.get(key);
      if (known === undefined) {
        const watch = bridge.watch("models", [environmentId, projectId], {
          value: [] as ReturnType<ReturnType<T3Client["modelsFor"]>["get"]>,
        });
        known = { get: () => watch.get().value, subscribe: watch.subscribe };
        models.set(key, known);
      }
      return known;
    },
    clone: (environmentId, source) =>
      forward<CloneState, Clone>(
        bridge.watch<"clone", CloneState>("clone", [environmentId, source], {
          state: "running",
          step: "Connecting",
          percent: null,
          output: null,
          problem: null,
          projectId: null,
          path: null,
        }),
        ["cancel", "retry"],
      ),
    search: (open = null): Search => {
      const watch = bridge.watch<"search", SearchState>("search", [open], {
        query: "",
        hits: [],
        title: null,
        pending: false,
        problem: null,
      });
      return {
        ...watch,
        set: (query, fits) => void watch.call("set", [query, fits]),
        picked: (ref, query) => void watch.call("picked", [ref, query]),
      };
    },
    suggest: (target): Suggester => {
      const watch = bridge.watch<"suggest", Suggestions>("suggest", [target], {
        text: "",
        cursor: 0,
        at: null,
        items: [],
        pending: false,
        problem: null,
      });
      return { ...watch, update: (text, cursor) => void watch.call("update", [text, cursor]) };
    },
    diff: (ref, source, options): Diff => {
      const watch = bridge.watch<"diff", DiffState>("diff", [ref, source, options], {
        source,
        files: [],
        base: null,
        loading: true,
        truncated: false,
        problem: null,
      });
      return {
        ...watch,
        patch: (fileId) => watch.call("patch", [fileId]),
        refresh: () => void watch.call("refresh", []),
      };
    },
    agents: (ref): Agents => {
      const watch = bridge.watch<"agents", AgentState>("agents", [ref], {
        loading: true,
        agents: [],
        working: 0,
      });
      return { ...watch, stop: (key) => watch.call("stop", [key]) };
    },
    terminals: { get: terminals.get, subscribe: terminals.subscribe },
    terminal: (ref, wanted, size, action, begins): Terminal => {
      const id =
        wanted ??
        nextTerminalId(
          terminals
            .get()
            .terminals.filter(
              (row) =>
                row.ref.threadId === ref.threadId && row.ref.environmentId === ref.environmentId,
            )
            .map((row) => row.id),
        );
      const watch = bridge.watch<"terminal", TerminalState>(
        "terminal",
        [ref, id, size, action, begins],
        {
          id,
          label: getTerminalLabel(id),
          folder: null,
          status: "connecting",
          problem: null,
          size: null,
        },
        [ref, id, size],
      );
      return {
        ...watch,
        output: watch.listen,
        write: (data) => void watch.call("write", [data]),
        reply: (data) => void watch.call("reply", [data]),
        resize: (next) => void watch.call("resize", [next]),
        clear: () => watch.call("clear", []),
        end: () => watch.call("end", []),
      };
    },
    git: (place): Git => {
      const watch = bridge.watch<"git", GitState>("git", [place], NO_REPOSITORY_YET);
      return {
        ...watch,
        run: (action, options) => watch.call("run", [action, options]),
        cancel: () => void watch.call("cancel", []),
        pull: () => watch.call("pull", []),
        switchTo: (branch) => watch.call("switchTo", [branch]),
        createBranch: (name) => watch.call("createBranch", [name]),
        pullRequestPage: (own) => watch.call("pullRequestPage", [own]),
        init: () => watch.call("init", []),
        hosts: () => watch.call("hosts", []),
        publish: (input) => watch.call("publish", [input]),
        refresh: () => watch.call("refresh", []),
      };
    },
  };
};
