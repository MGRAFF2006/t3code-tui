/** What ^C ^C stops and ^R goes on with. */
import type { Agents } from "../../client/areas/agents/types.ts";
import { count } from "../format.ts";
import type { Page } from "../types.ts";
import { type ArrangeOptions, isRestart, waits } from "./arrange.ts";
import { goneFrom, readsOnly } from "./moved.ts";
import type { Desk } from "./types.ts";

export interface Running {
  readonly stop: NonNullable<Page["stop"]>;
  readonly goOn: NonNullable<Page["goOn"]>;
  /** The turn that was stopped from here, before T3 says so itself. */
  readonly stopped: () => ArrangeOptions["stopped"];
  /** After every change of the thread. */
  readonly look: () => void;
  /** An agent the provider runs by itself is stopped through the thread it belongs to. */
  readonly belongsTo: (agents: Agents) => void;
  readonly close: () => void;
}

const GO_ON = "Go on.";
const STOPPED = "Stopped.";

export const lastTurn = ({ handle }: Pick<Desk, "handle">) =>
  handle.get().entries.findLast((entry) => !waits(entry))?.runId ?? null;

/** T3 resumes no turn that a restart ended, so a message has to. It takes the files of the box along, if there are any. */
export const canAskToGoOn = ({ handle, box }: Desk) => {
  const { running, requests, parent, entries } = handle.get();
  return (
    !running &&
    requests.length === 0 &&
    parent?.readOnly !== true &&
    box.files().length === 0 &&
    isRestart(entries.findLast((entry) => !waits(entry) && entry.kind !== "changes"))
  );
};

export function createRunning(desk: Desk): Running {
  const { app, handle, ref } = desk;
  const { clock } = app;
  let siblings: Agents | null = null;
  let stopped: ArrangeOptions["stopped"] = null;
  /** "Stopped." was said, and since then the agent was seen at rest. T3 says so a moment later. */
  let rests: "said" | "seen" | null = null;

  return {
    stop: () => {
      const { running, runningSince, background, setup } = handle.get();
      const blocked = readsOnly(desk);
      if (blocked !== null)
        return running || background.length > 0 || setup?.canCancel === true
          ? { name: "Stop", blocked, still: () => false, run: () => app.fail(blocked) }
          : null;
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
      if (!running) {
        // T3 has no way to cancel it once the agent works. It is a command in a terminal of the thread.
        const blocked =
          "The setup script still runs. ^T goes to its terminal, and ^C there ends it.";
        return setup?.state === "running"
          ? { name: "Stop", blocked, still: () => false, run: () => app.fail(blocked) }
          : null;
      }
      const queued = handle.get().entries.filter(({ kind }) => kind === "queued").length;
      const what =
        handle.get().parent === null ? "this turn" : `“${desk.row()?.title ?? handle.get().title}”`;
      return {
        name: `Stop ${what}${queued > 0 ? ` and pause ${count(queued, "queued message")}` : ""}`,
        // Another turn may have begun meanwhile, and nobody asked to stop that one.
        still: () => handle.get().running && handle.get().runningSince === runningSince,
        run: () => {
          const runId = lastTurn(desk);
          void app
            .act(() => handle.interrupt(), { say: STOPPED })
            .then((done) => {
              if (!done) return;
              stopped = { runId, from: runningSince, to: clock.now() };
              rests = "said";
            });
        },
      };
    },
    goOn: () => {
      const machine = desk.host();
      if (machine && desk.away() && !machine.signIn)
        return { words: "try now", run: () => app.client.retry(machine.environmentId) };
      const gone = goneFrom(desk);
      if (gone !== null) return gone.open && { words: `open on ${gone.machine}`, run: gone.open };
      const failed = desk.box.failedUploads();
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
      if (resumable === null && canAskToGoOn(desk))
        return {
          words: `send “${GO_ON}”`,
          run: () => {
            desk.reader.toEnd();
            void app.act(() => handle.send(GO_ON, "send"));
          },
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
    stopped: () => stopped,
    look: () => {
      if (rests === null) return;
      if (!handle.get().running) rests = "seen";
      else if (rests === "seen") {
        app.unsay(STOPPED);
        rests = null;
      }
    },
    belongsTo: (agents) => {
      siblings = agents;
    },
    close: () => siblings?.close(),
  };
}
