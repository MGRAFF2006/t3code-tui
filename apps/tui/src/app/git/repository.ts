/** The repository of a thread's folder, for actions that start on other pages too. */
import type { Git, GitDone, GitState } from "../../client/areas/git/types.ts";
import type { Place } from "../../client/place.ts";
import type { Line } from "../../ui/types.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import { running } from "../format.ts";
import type { App } from "../types.ts";

/** The server hands on what the program behind its model printed, which says nothing about what to do. */
const WRITING_FAILED = /^Text generation failed/u;

export interface Repository {
  readonly state: () => GitState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly git: Git;
  /** Runs one step with its progress in the status rule and says what came of it. */
  readonly run: (words: string, work: (git: Git) => Promise<GitDone>) => Promise<GitDone>;
  /** Stops watching once nothing runs any more. */
  readonly close: () => void;
}

/** `Pushing  pre-push: 41 tests passed  12s`: what runs, what its hook says, and how long already. */
export function progress(app: App, state: GitState, words: string): string {
  const now = state.running;
  if (!now) return words;
  const label = now.label.replace(/(?:\.{3}|…)$/u, "");
  const hook = now.hook && !label.includes(now.hook) ? `, ${now.hook} hook` : "";
  const spent = now.startedAt > 0 ? `  ${running(now.startedAt, app.clock.now())}` : "";
  const output = now.output ? `  ${now.output.trim()}` : "";
  return `${label}${hook}${spent}${output}`;
}

/** A refusing hook says why in its own words, so all of them are there to read and to copy. */
function showOutput(app: App, title: string, output: string): void {
  const text = output.trimEnd();
  let known: { readonly width: number; readonly lines: ReadonlyArray<Line> } | null = null;
  app.open({
    kind: "text",
    title,
    status: "It stopped here. Steps before this one are done",
    foot: () => "What Git and the checks of the repository printed.",
    keys: [{ key: "c", label: "copy", run: () => app.copy(text, "Output") }],
    lines: (width) => {
      if (known?.width !== width) known = { width, lines: paragraph(text, width) };
      return known.lines;
    },
  });
}

/** T3 keeps Git's own words to itself, so the command is there to run where they are seen. */
function offerShell(app: App, ref: Place, message: string, wanted: string): void {
  if (!("threadId" in ref)) {
    app.fail(message);
    return;
  }
  // The shell opens in the thread's own folder.
  const command =
    ref.repository === undefined
      ? wanted
      : wanted.replace(/^git /u, `git -C '${ref.repository.replaceAll("'", `'\\''`)}' `);
  app.open({
    kind: "choose",
    title: "It stopped here",
    text: message,
    answers: [
      {
        key: "s",
        label: `Run “${command}” in a shell to see why`,
        run: () =>
          void import("../terminal/open.ts").then(({ runInTerminal }) =>
            runInTerminal(app, ref, { id: "git", name: command, command }),
          ),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

export function openRepository(app: App, ref: Place): Repository {
  const git = app.client.git(ref);
  let busy = false;
  let closing = false;
  const finish = () => {
    if (closing && !busy) git.close();
  };
  return {
    state: git.get,
    subscribe: git.subscribe,
    git,
    run: async (words, work) => {
      busy = true;
      const done = await app.busy(() => progress(app, git.get(), words), work(git));
      busy = false;
      finish();
      if (done.ok) app.say(done.detail ? `${done.title}  ${done.detail}` : done.title);
      else if (done.output) {
        showOutput(app, done.message, done.output);
      } else if (done.shell)
        // Without a name for the other side Git only complains about that.
        offerShell(
          app,
          ref,
          done.message,
          done.shell === "git push" && !git.get().tracked ? "git push -u origin HEAD" : done.shell,
        );
      else
        app.fail(
          WRITING_FAILED.test(done.message)
            ? words.includes("pull request")
              ? "The branch is on the remote, but T3 could not write the pull request: its model did not answer. Try again later, or create it in the browser."
              : "T3 could not write the message, because its model did not answer. Write one yourself: m, Commit, Message."
            : done.message,
        );
      return done;
    },
    close: () => {
      closing = true;
      finish();
    },
  };
}

/** Waits until the state of the repository is known, then goes on with it. */
export function withRepository(
  app: App,
  ref: Place,
  use: (repository: Repository) => Promise<unknown> | void,
): void {
  const repository = openRepository(app, ref);
  let stop = () => {};
  const look = () => {
    const { loading, problem } = repository.state();
    if (loading) return;
    stop();
    stop = () => {};
    if (problem !== null) {
      app.fail(problem);
      repository.close();
      return;
    }
    void Promise.resolve(use(repository)).finally(repository.close);
  };
  stop = repository.subscribe(look);
  look();
}
