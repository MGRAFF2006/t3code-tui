/** Connecting a machine from the first step to its threads in the list, or to what else can be tried. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  KnownMachine,
  KnownWay,
  Setup,
  SetupFailure,
  SetupQuestion,
} from "../../client/areas/known/types.ts";
import { waiting } from "../threads/state.ts";
import { isWorking } from "../threads/working.ts";
import type { Action, App } from "../types.ts";
import { knownIn, leaveOut, missing, noteWork } from "./known.ts";
import { askForLink } from "./page.ts";

interface Running {
  readonly name: string;
  readonly setup: Setup;
  readonly since: number;
}
const all = new WeakMap<App["client"], Set<Running>>();
const runningIn = (app: App): Set<Running> => {
  const known = all.get(app.client) ?? new Set<Running>();
  all.set(app.client, known);
  return known;
};
export const connecting = (app: App): ReadonlyArray<Running> => [...runningIn(app)];

/** So long the threads of a machine that just connected are waited for, to say what is there. */
const THREADS_MS = 3_000;

const LATER = "It goes on running there, and starts again when this program connects later.";
/** Nothing is started or installed on another machine without this yes. */
function ask(app: App, setup: Setup, question: SetupQuestion): void {
  const { kind, machine, command, version, folder, hasData } = question;
  const starts = kind === "start";
  let yes = false;
  app.open({
    kind: "choose",
    title: `${starts ? "Start" : "Install"} T3 on ${machine}?`,
    text: starts
      ? `T3 Code ${version} is there and does not run. This would run there: ${command}. ${LATER}`
      : `${hasData ? `T3 Code does not run on ${machine}, its data is there` : "T3 Code is not there"}. Version ${version} would go into ${folder ?? "its folder"}, and this would run then: ${command}. ${LATER}`,
    answers: [
      { key: "n", label: "Not now", run: () => {} },
      {
        key: "y",
        label: starts ? "Start it" : "Install and start it",
        run: () => {
          yes = true;
          setup.answer(true);
        },
      },
    ],
    // Esc is a no as well. The sheet is closed before its answer runs.
    closed: () => queueMicrotask(() => !yes && setup.answer(false)),
  });
}

interface Goal {
  readonly name: string;
  /** null: only what was typed is known of it. */
  readonly machine: KnownMachine | null;
  readonly begin: () => Setup;
}

/** Its threads come a moment after the machine itself. */
const arrived = (app: App, id: EnvironmentId | null) =>
  new Promise<void>((resolve) => {
    const isThere = () =>
      app.overview().threads.some(({ ref }) => ref.environmentId === id) || id === null;
    if (isThere()) {
      resolve();
      return;
    }
    const end = () => {
      stop();
      cancel();
      resolve();
    };
    const stop = app.client.overview.subscribe(() => isThere() && end());
    const cancel = app.clock.later(THREADS_MS, end);
  });

function welcome(app: App, name: string, id: EnvironmentId | null): void {
  const overview = app.overview();
  const isIts = ({ ref }: { readonly ref: { readonly environmentId: EnvironmentId } }) =>
    ref.environmentId === id;
  const works = overview.threads.filter((row) => isIts(row) && isWorking(row, overview)).length;
  const needs = waiting(overview).filter(isIts).length;
  const there = [
    ...(works > 0 ? [`${works} working`] : []),
    ...(needs > 0 ? [`${needs} ${needs === 1 ? "needs" : "need"} you`] : []),
  ];
  app.say(`${name} is connected.${there.length > 0 ? ` ${there.join(", ")}.` : ""}`);
}

function start(app: App, goal: Goal): void {
  const { name, begin } = goal;
  const isHere = app.here();
  const setup = begin();
  const own: Running = { name, setup, since: app.clock.now() };
  runningIn(app).add(own);
  let asked = false;
  /** The question came when the person was somewhere else. Its yes starts something there, so it is not asked then. */
  let missed = false;
  let stop = () => {};
  const ended = new Promise<void>((resolve) => {
    const look = () => {
      const { state, question } = setup.get();
      if (state === "asks" && question && !asked) {
        asked = true;
        missed = !isHere();
        if (missed) setup.answer(false);
        else app.anyway(() => ask(app, setup, question));
      }
      if (state === "done" || state === "failed" || state === "cancelled") resolve();
      app.redraw("data");
    };
    stop = setup.subscribe(look);
    look();
  });
  const words = () => setup.get().steps.at(-1)?.words ?? `Connecting to ${name}`;
  void app.busy(words, ended).then(async () => {
    stop();
    runningIn(app).delete(own);
    const { state, failure, environmentId } = setup.get();
    setup.close();
    if (state === "done") {
      noteWork(app);
      await arrived(app, environmentId);
      welcome(app, name, environmentId);
    } else if (missed)
      app.whenQuiet(`T3 Code does not run on ${name}. Connect it again to start it.`);
    else if (state === "cancelled") app.say(`Stopped connecting to ${name}.`);
    else explain(app, goal, failure, own.since);
  });
}

/** The same way again would end the same. */
const HOPELESS: ReadonlySet<string> = new Set(["no right", "not linked", "narrow link"]);

/** What worked, what did not, and the ways that are left. */
function explain(app: App, goal: Goal, failure: SetupFailure | null, since: number): void {
  const { name, machine } = goal;
  const text = failure?.text ?? `${name} could not be connected.`;
  const again = () => start(app, goal);
  const through = machine?.ways.find((way) => way.kind === "link");
  const ways = (failure?.left ?? []).flatMap((way) => {
    if (way === "by link")
      return [
        {
          label: "By a link",
          note: `\`t3 pair\` on ${name} prints it`,
          run: () => askForLink(app, () => noteWork(app)),
        },
      ];
    if (machine === null) return [];
    return [
      way === "ssh"
        ? {
            label: "Go through SSH",
            note: "it may ask for a password",
            run: () => connectKnown(app, machine, "ssh"),
          }
        : {
            label: `Go through ${through?.kind === "link" ? through.throughLabel : "T3"}`,
            note: "it has a link there",
            run: () => connectKnown(app, machine, "link"),
          },
    ];
  });
  const retry = { label: "Try again", note: undefined, run: again };
  const kind = failure?.kind ?? "other";
  const answers =
    kind === "versions"
      ? []
      : kind === "ssh"
        ? [retry, ...ways]
        : HOPELESS.has(kind)
          ? ways
          : [...ways, retry];
  // Whoever pressed a key since went on to something else, and a question would take the next ones.
  if (!app.isFree() || app.idleFor() < app.clock.now() - since) {
    app.fail(
      `${name} could not be connected.`,
      () => explain(app, goal, failure, app.clock.now()),
      "says why and what else there is",
    );
    return;
  }
  app.open({
    kind: "choose",
    title: `${name} could not be connected`,
    text,
    answers:
      answers.length === 0
        ? [{ key: "n", label: "Close", run: () => {} }]
        : answers.map(({ label, note, run }, index) => ({
            key: String(index + 1),
            label,
            ...(note !== undefined && { note }),
            run,
          })),
  });
}

export function connectKnown(app: App, machine: KnownMachine, way?: KnownWay["kind"]): void {
  if (connecting(app).some(({ name }) => name === machine.name)) {
    app.say(`${machine.name} is being connected already.`);
    return;
  }
  // Nothing knows a way to it any more but a link from there.
  if (machine.ways.length === 0) {
    askForLink(app, () => noteWork(app));
    return;
  }
  start(app, {
    name: machine.name,
    machine,
    begin: () => app.client.connectKnown(machine.id, way),
  });
}

export const connectHost = (app: App, host: string): void =>
  start(app, { name: host, machine: null, begin: () => app.client.addSsh(host) });

/** For `^C` `^C` in the list, and in ^K from everywhere. */
export const stopConnecting = (app: App) => {
  const last = connecting(app).at(-1);
  if (!last) return null;
  return {
    name: `Stop connecting to ${last.name}`,
    run: () => last.setup.cancel(),
    still: () => connecting(app).includes(last),
  };
};
export const connectCommands = (app: App): ReadonlyArray<Action> => [
  ...connecting(app).map(({ name, setup }) => ({
    id: `connect.stop:${name}`,
    name: `Stop connecting to ${name}`,
    terms: ["cancel", "ssh"],
    run: () => setup.cancel(),
  })),
  ...missing(app, knownIn(app).get().machines).map(({ name }) => ({
    id: `connect.leaveOut:${name}`,
    name: `Leave ${name} out`,
    terms: ["hide", "not connected", "machine"],
    run: () => {
      leaveOut(app, name, true);
      app.say(`${name} is not named in the list any more. “Environments” brings it back.`);
    },
  })),
];
