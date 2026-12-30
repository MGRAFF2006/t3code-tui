/** Runs what an action asks of a machine: says what came of it, and keeps how to take it back. */
import type { Result } from "../../client/types.ts";
import { named } from "../format.ts";
import type { App } from "../types.ts";
import type { Feedback } from "./feedback.ts";
import { pageOf, type Undo, undoneWords, withoutOffer } from "./undo.ts";

const SLOW_MS = 300;
/** So long a machine is waited for that somebody tries again. */
const REACH_MS = 5_000;
const MISTAKE =
  "This did not work because of a mistake in this client. Check whether it went through.";

export interface Acting {
  readonly act: App["act"];
  readonly enter: App["enter"];
  readonly push: App["undo"]["push"];
  readonly takeBack: () => void;
}

export function createActing(host: {
  readonly app: App;
  readonly undo: Undo;
  readonly feedback: Feedback;
  /** Another number after each change of the page the keys go to. */
  readonly visitNow: () => number;
  /** Puts the bar of the list on this thread. */
  readonly mark: (key: string) => void;
}): Acting {
  const { app, undo, feedback, visitNow, mark } = host;
  const threadOf = (key: string | undefined) =>
    key === undefined ? undefined : app.overview().threads.find((row) => row.key === key);

  /** Whoever tries again because a machine was away wants it tried now, not when its next turn comes. */
  const reached = (why: string): Promise<void> => {
    const phaseOf = (id: string) =>
      app.overview().hosts.find(({ environmentId }) => environmentId === id)?.phase;
    const lost = app
      .overview()
      .hosts.find(
        ({ label, phase }) =>
          (phase === "reconnecting" || phase === "offline") &&
          why.startsWith(`${label} is not connected`),
      );
    if (lost === undefined) return Promise.resolve();
    const { environmentId, label } = lost;
    const back = new Promise<void>((resolve) => {
      const end = () => {
        stop();
        cancel();
        resolve();
      };
      const stop = app.client.overview.subscribe(
        () => phaseOf(environmentId) === "connected" && end(),
      );
      const cancel = app.clock.later(REACH_MS, end);
    });
    app.client.retry(environmentId);
    return app.busy(`Trying ${label}`, back);
  };

  const act = async (
    work: Parameters<App["act"]>[0],
    done: NonNullable<Parameters<App["act"]>[1]> = {},
    takesBack = false,
    /** Takes what a failure says, for a line that is still open. */
    refuse?: (message: string) => void,
  ): Promise<boolean> => {
    // What the last action said is over, and what this one says belongs to the page it began on.
    if (feedback.notice()?.kind === "said") feedback.clear();
    const from = app.page();
    const visit = visitNow();
    const isHere = app.here();
    const working = (async () => work())();
    // Most answers come at once. Only what takes longer says so.
    const stopWaiting = app.clock.later(SLOW_MS, () => {
      void app.busy(done.busy ?? "One moment", working);
    });
    // What is thrown is a mistake of this client. It must not take the program with it.
    const result = await working.catch((): Result => ({ ok: false, message: MISTAKE }));
    stopWaiting();
    if (!result.ok && refuse) {
      refuse(result.message);
      return false;
    }
    if (!result.ok) {
      const elsewhere = app.page() === from ? null : from.thread?.();
      const thread = threadOf(
        done.about ?? (elsewhere ? `${elsewhere.environmentId}:${elsewhere.threadId}` : undefined),
      );
      // Meanwhile the row may have left and come back, and the bar with it to another one.
      if (thread && done.about !== undefined && isHere()) mark(thread.key);
      const name = thread ? `${named(thread.title)}: ` : "";
      app.fail(
        `${name}${result.message}`,
        done.inForm === true
          ? undefined
          : () => void reached(result.message).then(() => act(work, done, takesBack)),
      );
      return false;
    }
    if (done.undo)
      undo.push({
        run: done.undo,
        about: done.about,
        undoes: done.undoes,
        undone: done.undone,
        said: done.say ?? null,
        page: pageOf(from),
        visit,
      });
    else if (done.say !== undefined && !takesBack) undo.end();
    if (done.say !== undefined && app.page() === from) app.say(done.say);
    app.redraw();
    return true;
  };

  return {
    act: (work, done) => act(work, done),
    enter: async (work, done) => {
      let why: string | null = null;
      await act(work, done, false, (message) => {
        why = message;
      });
      return why;
    },
    push: (run, about, undone) =>
      undo.push({
        run,
        about,
        undoes: undefined,
        undone,
        said: null,
        page: pageOf(app.page()),
        visit: visitNow(),
      }),
    takeBack: () => {
      const step = undo.next(app.page());
      if (!step) return;
      const title = threadOf(step.about)?.title ?? null;
      const takeBack = () => {
        undo.remove(step);
        const isHere = app.here();
        void act(step.run, { say: undoneWords(step, title && named(title)) }, true).then((done) => {
          if (done && step.about !== undefined && isHere()) mark(step.about);
          app.redraw();
        });
      };
      if (!step.page.isFile || step.visit === visitNow()) {
        takeBack();
        return;
      }
      app.open({
        kind: "choose",
        title: `Take back the last change in ${step.page.title}?`,
        text: `${withoutOffer(step.said ?? "")} That was before you went somewhere else.`.trimStart(),
        answers: [
          { key: "n", label: "Leave it as it is", run: () => {} },
          { key: "y", label: "Take it back", run: takeBack },
        ],
      });
    },
  };
}
