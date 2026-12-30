/** The worker's side: opens what the interface asks for, and sends what changed. */
// oxlint-disable effecttsgo/global-timers -- plain messages between two threads
import type { LiveTerminal } from "../areas/terminals/live.ts";
import type { Signal } from "../types.ts";
import { createSending } from "./changes.ts";
import type { EarlyClient, Started } from "../live.ts";
import type { FromWorker, LiveClient, ToWorker, Watched, WatchedName } from "./protocol.ts";

/** Echo of a key should not wait, a flood should not come in thousands of pieces. */
const OUTPUT_MS = 4;

interface Pump {
  readonly listen: () => void;
  readonly drained: () => void;
  readonly stop: () => void;
}

type Closable = Signal<object> & { readonly close?: () => void };

/** A list on its own crosses as the only field of a state. */
const boxed = <A>(source: Signal<A>): Closable => ({
  get: () => ({ value: source.get() }),
  subscribe: source.subscribe,
});

type Opens<Client, Name extends WatchedName> = {
  readonly [Each in Name]: (client: Client, ...args: Watched[Each]) => Closable;
};

const EARLY = {
  overview: (client) => client.overview,
  older: (client) => client.older,
  placement: (client) => client.placement,
  settings: (client, environmentId, projectId) => client.settings(environmentId, projectId),
  archivedThreads: (client) => client.archivedThreads(),
  tagFilter: (client, environmentId) => client.tagFilter(environmentId),
  forwards: (client, environmentId) => client.forwards(environmentId),
  secrets: (client, environmentId) => client.secrets(environmentId),
  knownMachines: (client) => client.knownMachines(),
  connectKnown: (client, id, way) => client.connectKnown(id, way),
  addSsh: (client, host) => client.addSsh(host),
  machines: (client) => client.machines(),
  sshQuestions: (client) => client.sshQuestions,
  uploads: (client) => client.uploads,
  thread: (client, ref, foldUpdates = false) => {
    const thread = client.open(ref);
    if (foldUpdates) thread.foldUpdates(true);
    return thread;
  },
  newThreadDefaults: (client, environmentId, projectId) =>
    boxed(client.newThreadDefaults(environmentId, projectId)),
  models: (client, environmentId, projectId) => boxed(client.modelsFor(environmentId, projectId)),
  search: (client, open) => client.search(open),
  suggest: (client, target) => client.suggest(target),
  agents: (client, ref) => client.agents(ref),
  terminals: (client) => client.terminals,
  terminal: (client, ...where) => client.terminal(...where),
} satisfies Partial<Opens<EarlyClient, WatchedName>>;

/** The first of these loads the rest of the client. */
const LATE: Opens<LiveClient, Exclude<WatchedName, keyof typeof EARLY>> = {
  linkedThread: (client, through, target) => client.openLinked(through, target),
  access: (client, environmentId) => client.access(environmentId),
  diagnostics: (client, environmentId) => client.diagnostics(environmentId),
  storage: (client, environmentId) => client.storage(environmentId),
  previews: (client, ref) => client.previews(ref),
  devices: (client, environmentId) => client.devices(environmentId),
  scheduledTasks: (client, environmentId) => client.scheduledTasks(environmentId),
  workflows: (client, environmentId) => client.workflows(environmentId),
  workflowRun: (client, environmentId, runId) => client.workflowRun(environmentId, runId),
  reviewGuide: (client, ref) => client.reviewGuide(ref),
  scripts: (client, environmentId, projectId) => client.scripts(environmentId, projectId),
  tools: (client, environmentId, projectId) => client.tools(environmentId, projectId),
  agentSessions: (client, environmentId, id, projectId) =>
    client.agentSessions(environmentId, id, projectId),
  voice: (client, environmentId) => client.voice(environmentId),
  transcribe: (client, environmentId, request) => client.transcribe(environmentId, request),
  speak: (client, environmentId, request) => client.speak(environmentId, request),
  forges: (client, environmentId) => client.forges(environmentId),
  repositoryAccount: (client, environmentId, projectId) =>
    client.repositoryAccount(environmentId, projectId),
  signInForge: (client, environmentId, kind) => client.signInForge(environmentId, kind),
  trackers: (client, environmentId) => client.trackers(environmentId),
  prices: (client, environmentId) => client.prices(environmentId),
  generators: (client, environmentId) => client.generators(environmentId),
  limitSources: (client, environmentId) => client.limitSources(environmentId),
  agentSettings: (client, environmentId, id) => client.agentSettings(environmentId, id),
  machineLinks: (client, environmentId) => client.machineLinks(environmentId),
  providers: (client, environmentId) => client.providers(environmentId),
  signInAgent: (client, environmentId, id) => client.signInAgent(environmentId, id),
  year: (client) => client.year(),
  usage: (client, days, environmentIds) => client.usage(days, environmentIds),
  clone: (client, environmentId, source) => client.clone(environmentId, source),
  diff: (client, ref, source, options) => client.diff(ref, source, options),
  git: (client, place) => client.git(place),
  pullRequests: (client, search) => client.pullRequests(search),
  pullRequest: (client, ref) => client.pullRequest(ref),
  pullRequestDiff: (client, ref, commit) => client.pullRequestDiff(ref, commit),
  issues: (client, search) => client.issues(search),
  issue: (client, ref) => client.issue(ref),
};
const isEarly = (name: WatchedName): name is keyof typeof EARLY => name in EARLY;

export function serve({ client: early, whole }: Started, post: (message: FromWorker) => void) {
  let client: EarlyClient | LiveClient = early;
  const open = new Map<
    number,
    { readonly target: Closable; readonly output: Pump | null; readonly stop: () => void }
  >();

  /** Hands on one piece of output at a time, so a flood waits here and not in front of the keyboard. */
  const pump = (watched: number, pull: LiveTerminal["pull"]): Pump => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;
    let listening = false;
    const send = () => {
      timer = null;
      if (busy || !listening) return;
      const chunk = pull.next();
      if (chunk === null) return;
      busy = true;
      post({ type: "output", watch: watched, chunk });
    };
    const soon = () => {
      if (!busy && listening) timer ??= setTimeout(send, OUTPUT_MS);
    };
    const stop = pull.subscribe(soon);
    return {
      listen: () => {
        listening = true;
        busy = false;
        pull.restart();
      },
      drained: () => {
        busy = false;
        soon();
      },
      stop: () => {
        stop();
        if (timer !== null) clearTimeout(timer);
      },
    };
  };

  const watch = (id: number, name: WatchedName, args: ReadonlyArray<unknown>) => {
    const start = (isEarly(name) ? EARLY[name] : LATE[name]) as (
      client: EarlyClient | LiveClient,
      ...args: ReadonlyArray<unknown>
    ) => Closable;
    const target = start(client, ...args);
    const changeOf = createSending();
    const send = () => post({ type: "state", watch: id, change: changeOf(target.get()) });
    const stops = [target.subscribe(send)];
    send();
    if (name === "thread") {
      const { models } = target as unknown as ReturnType<LiveClient["open"]>;
      const sendModels = () => post({ type: "models", watch: id, models: models.get() });
      stops.push(models.subscribe(sendModels));
      sendModels();
    }
    const output = name === "terminal" ? pump(id, (target as unknown as LiveTerminal).pull) : null;
    if (output) stops.push(output.stop);
    open.set(id, {
      target,
      output,
      stop: () => {
        for (const stop of stops) stop();
        target.close?.();
      },
    });
  };

  const answer = (message: ToWorker) => {
    switch (message.type) {
      case "watch":
        return watch(message.watch, message.name, message.args);
      case "listen":
        return open.get(message.watch)?.output?.listen();
      case "drained":
        return open.get(message.watch)?.output?.drained();
      case "unwatch":
        open.get(message.watch)?.stop();
        return void open.delete(message.watch);
      case "call": {
        const target = message.watch === null ? client : open.get(message.watch)?.target;
        const method = target && (target as unknown as Record<string, unknown>)[message.method];
        if (typeof method !== "function")
          return post({ type: "answer", call: message.call, value: undefined });
        void new Promise((resolve) => resolve(method(...message.args))).then(
          (value) => post({ type: "answer", call: message.call, value }),
          () => post({ type: "failed", call: message.call }),
        );
      }
    }
  };

  const needsWhole = (message: ToWorker) =>
    client === early &&
    ((message.type === "watch" && !isEarly(message.name)) ||
      (message.type === "call" && message.watch === null && !(message.method in early)));
  /** What came while the rest of the client was loading. Everything is answered in its order. */
  let held: Array<ToWorker> | null = null;
  return (message: ToWorker) => {
    if (held !== null) held.push(message);
    else if (!needsWhole(message)) answer(message);
    else {
      held = [message];
      void whole().then((all) => {
        client = all;
        const messages = held ?? [];
        held = null;
        messages.forEach(answer);
      });
    }
  };
}
