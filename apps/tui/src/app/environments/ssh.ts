/** T3 Code on a machine that only SSH reaches: found or started there, and installed when it is missing. */
import type { Setup, SetupQuestion } from "../../client/areas/known/types.ts";
import type { SshHost } from "../../client/areas/machines/types.ts";
import type { Action, App } from "../types.ts";

const running = new WeakMap<App["client"], Map<string, Setup>>();
const setups = (app: App) => {
  const known = running.get(app.client) ?? new Map<string, Setup>();
  running.set(app.client, known);
  return known;
};

const LATER = "It goes on running there, and is started again when this program connects later.";
/** Nothing is started or installed on another machine without this yes. */
function askSetup(app: App, setup: Setup, question: SetupQuestion): void {
  const { kind, machine, command, version, folder } = question;
  const starts = kind === "start";
  let yes = false;
  app.open({
    kind: "choose",
    title: starts ? `Start T3 on ${machine}?` : `Install T3 on ${machine}?`,
    text: starts
      ? `T3 Code ${version} is there and does not run. This runs there: ${command}. ${LATER}`
      : `T3 Code is not there. Version ${version} is downloaded into ${folder ?? "its folder"}, and this runs there then: ${command}. ${LATER}`,
    answers: [
      {
        key: "y",
        label: starts ? "Start it" : "Install and start it",
        run: () => {
          yes = true;
          setup.answer(true);
        },
      },
      { key: "n", label: "Not now", run: () => {} },
    ],
    // Esc is a no as well. The sheet is closed before its answer runs.
    closed: () => queueMicrotask(() => !yes && setup.answer(false)),
  });
}

function connect(app: App, host: string): void {
  const setup = app.client.addSsh(host);
  setups(app).set(host, setup);
  let stop = () => {};
  let asked = false;
  const ended = new Promise<void>((resolve) => {
    const look = () => {
      const { state, question } = setup.get();
      if (state === "asks" && question && !asked) {
        asked = true;
        askSetup(app, setup, question);
      }
      if (state === "done" || state === "failed" || state === "cancelled") resolve();
    };
    stop = setup.subscribe(look);
    look();
  });
  void app.busy(`Connecting to ${host} over SSH`, ended).then(() => {
    stop();
    setups(app).delete(host);
    const { state, failure } = setup.get();
    setup.close();
    if (state === "done") app.say(`${host} is connected and remembered.`);
    else if (state === "cancelled") app.say(`Stopped connecting to ${host}.`);
    else app.fail(failure?.text ?? `${host} could not be connected.`, () => connect(app, host));
  });
}

export function openSsh(app: App): void {
  let hosts: ReadonlyArray<SshHost> = [];
  void app.client.sshHosts().then((found) => {
    if (found.ok) hosts = found.hosts;
    app.redraw("data");
  });
  app.open({
    kind: "pick",
    title: "Connect over SSH",
    placeholder: "user@host, or one your SSH knows",
    enter: "connect",
    long: true,
    empty: "Write where to connect to, such as mathis@homelab.",
    rows: (query) => {
      const typed = query.trim();
      const known = hosts.filter(({ name, address }) =>
        `${name} ${address}`.toLowerCase().includes(typed.toLowerCase()),
      );
      return [
        ...known.map(({ name, address, from }) => ({
          key: `host:${name}`,
          title: name,
          note: address === name ? "" : address,
          right: from === "config" ? "from your SSH settings" : "connected before",
          run: () => connect(app, name),
        })),
        ...(typed === "" || known.some(({ name }) => name === typed) || /\s/u.test(typed)
          ? []
          : [{ key: "typed", title: typed, run: () => connect(app, typed) }]),
      ];
    },
  });
}

export const sshCommands = (app: App): ReadonlyArray<Action> =>
  [...setups(app)].map(([host, setup]) => ({
    id: `environment.stopSsh:${host}`,
    name: `Stop connecting to ${host}`,
    terms: ["cancel", "ssh"],
    run: () => setup.cancel(),
  }));

/** `ssh` can ask at any time, also when a saved machine connects again. Nothing somebody is in the middle of is covered. */
export function answerSshQuestions(app: App): () => void {
  const { sshQuestions, answerSsh } = app.client;
  let shown: string | null = null;
  const look = () => {
    const question = sshQuestions.get().questions[0];
    if (!question || question.id === shown || !app.isFree()) return;
    shown = question.id;
    let answered = false;
    app.open({
      kind: "ask",
      title: `SSH to ${question.destination}`,
      about:
        question.attempt > 1
          ? "That was not right. Try again."
          : "SSH asks, and T3 does not keep it.",
      placeholder: question.prompt,
      secret: true,
      enter: "sign in",
      run: (text) => {
        answered = true;
        answerSsh(question.id, text);
        return null;
      },
      closed: () => {
        if (!answered) queueMicrotask(() => !answered && answerSsh(question.id, null));
        queueMicrotask(look);
      },
    });
  };
  const stops = [sshQuestions.subscribe(look), app.whenFree(look)];
  look();
  return () => {
    for (const stop of stops) stop();
  };
}
