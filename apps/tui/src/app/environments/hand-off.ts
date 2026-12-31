/** A thread goes on at another machine, with its conversation and its code. */
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { HandOff, HandOffTarget } from "../../client/areas/links/types.ts";
import type { ThreadRow } from "../../client/types.ts";
import type { Conversation } from "../conversation/types.ts";
import { shortFolder } from "../terminal/list.ts";
import { needing } from "../rights.ts";
import type { Action, App } from "../types.ts";

const conversation = (app: App): Conversation | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
const stateOf = (app: App): HandOff | null => conversation(app)?.desk.handle.get().handOff ?? null;

function move(app: App, row: ThreadRow, target: HandOffTarget, projectId?: ProjectId): void {
  const { label, environmentId } = target;
  app.open({
    kind: "choose",
    title: `Continue on ${label}?`,
    text: "The conversation and the code go there, also what is not committed. Here a copy stays that takes no more messages.",
    answers: [
      {
        key: "y",
        label: `Move it to ${label}`,
        run: () =>
          void app
            .busy(
              `Moving the thread to ${label}`,
              app.client.handOff(row.ref, environmentId, projectId),
            )
            .then((done) => {
              if (!done.ok) app.fail(done.message, () => move(app, row, target, projectId));
              else app.say(`${label} has the thread, or takes it when this turn ends.`);
            }),
      },
      { key: "n", label: "Leave it here", run: () => {} },
    ],
  });
}

function chooseProject(app: App, row: ThreadRow, target: HandOffTarget): void {
  const { projects, label } = target;
  if (projects === null) {
    move(app, row, target);
    return;
  }
  app.open({
    kind: "pick",
    title: `Which project on ${label}?`,
    placeholder: "Type to filter",
    enter: "choose",
    rows: (query) =>
      projects
        .filter(({ title, path }) =>
          `${title} ${path}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map(({ id, title, path }) => ({
          key: id,
          title,
          note: shortFolder(path),
          run: () => move(app, row, target, id),
        })),
  });
}

async function openHandOff(app: App, row: ThreadRow): Promise<void> {
  const found = await app.busy("Asking the linked machines", app.client.handOffTargets(row.ref));
  if (!found.ok) {
    app.fail(found.message);
    return;
  }
  const { targets } = found;
  app.open({
    kind: "pick",
    title: "Continue on which machine?",
    placeholder: "Type to filter",
    enter: "continue there",
    empty:
      targets.length === 0
        ? "This machine is linked to no other one. ^K “Machines”, then m, links it."
        : "No machine matches.",
    rows: (query) =>
      targets
        .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
        .map((target) => ({
          key: target.environmentId,
          title: target.label,
          disabled: target.blocked,
          run: () => chooseProject(app, row, target),
        })),
  });
}

export const handOffActions: ReadonlyArray<Action> = needing(
  {
    "thread.handOff": "orchestration:operate",
    "thread.takeOver": "orchestration:operate",
  },
  [
    {
      id: "thread.handOff",
      name: "Continue on another machine",
      terms: ["another environment", "machine", "move", "hand off", "elsewhere"],
      on: "thread",
      when: (app) => {
        const row = app.target();
        if (!row) return false;
        const state = stateOf(app)?.state;
        if (state === "moved") return false;
        if (state === "moving" || state === "waiting") return "It is on its way already.";
        const host = app
          .overview()
          .hosts.find((each) => each.environmentId === row.ref.environmentId);
        return host?.phase === "connected" || "This needs the connection to its machine.";
      },
      run: (app) => {
        const row = app.target();
        if (row) void openHandOff(app, row);
      },
    },
    {
      id: "thread.handOffStop",
      name: (app) =>
        stateOf(app)?.state === "failed" ? "Forget the failed move" : "Keep the thread here",
      terms: ["cancel", "move", "hand off"],
      when: (app) => ["waiting", "failed"].includes(stateOf(app)?.state ?? ""),
      run: (app) => {
        const page = conversation(app);
        if (page)
          void app.act(() => app.client.stopHandOff(page.desk.ref), {
            say: "The thread stays here.",
          });
      },
    },
    {
      id: "thread.handOffOpen",
      name: (app) => `Open the thread on ${stateOf(app)?.machine ?? "the other machine"}`,
      terms: ["moved", "hand off"],
      when: (app) => {
        const state = stateOf(app);
        if (state?.state !== "moved" || state.ref === null) return false;
        return (
          app.rowOf(state.ref) !== null ||
          `This terminal does not know ${state.machine}. ^K “Pair with a machine” connects it.`
        );
      },
      run: (app) => {
        const ref = stateOf(app)?.ref;
        if (ref) app.openThread(ref);
      },
    },
    {
      id: "thread.takeOver",
      name: "Let its agent work as usual here",
      terms: ["take over", "limited", "hand off"],
      when: (app) => stateOf(app)?.state === "limited",
      run: (app) => {
        const page = conversation(app);
        if (page)
          void app.act(() => app.client.takeOver(page.desk.ref), {
            say: "It is an ordinary thread of this machine now.",
          });
      },
    },
  ],
);
