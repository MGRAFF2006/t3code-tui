/** T3 Code of a machine: a newer one, or another kind of releases. Every yes restarts it there. */
import type { Machine, MachineList } from "../../client/areas/machines/types.ts";
import { count } from "../format.ts";
import { refused } from "../rights.ts";
import type { App } from "../types.ts";

const interrupted = (app: App, id: Machine["environmentId"]) => {
  const working = app
    .overview()
    .threads.filter((row) => row.ref.environmentId === id && row.runningSince !== null).length;
  return working === 0 ? "" : `, and ${count(working, "working thread")} may be interrupted`;
};

export function update(app: App, list: MachineList, machine: Machine): void {
  const { environmentId, label, version, update: now } = machine;
  if (now.running !== null) return;
  if (now.blocked !== null) {
    app.fail(now.blocked);
    return;
  }
  const { latest } = now;
  if (latest === null) {
    void app
      .act(() => list.lookForUpdates(), { busy: "Asking GitHub for the newest version" })
      .then((done) => {
        if (!done) return;
        const found = list.get().machines.find((each) => each.environmentId === environmentId);
        if (found?.update.latest) update(app, list, found);
        else app.say(`${label} has the newest version.`);
      });
    return;
  }
  app.open({
    kind: "choose",
    title: `Update T3 Code on ${label}?`,
    text: `From ${version ?? "an unknown version"} to ${latest}. T3 Code restarts there${interrupted(app, environmentId)}.`,
    answers: [
      {
        key: "y",
        label: "Update it",
        run: () =>
          void app
            .busy(() => {
              const at = list.get().machines.find((each) => each.environmentId === environmentId);
              return `Updating ${label}  ${at?.update.running ?? ""}`.trimEnd();
            }, list.update(environmentId))
            .then((done) => {
              if (done.ok) app.say(`${label} has T3 Code ${latest} now.`);
              else app.fail(done.message);
            }),
      },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}

export const TRACK = { stable: "stable", nightly: "nightly" } as const;

/** Which releases a machine gets. The other track is looked up first, because the machine's database can forbid it. */
export async function moveTrack(app: App, list: MachineList, machine: Machine): Promise<void> {
  const { environmentId, label, version, track, update: now } = machine;
  if (track === null || now.running !== null) return;
  if (refused(app, environmentId, "environment:maintain")) return;
  const to = track === "stable" ? "nightly" : "stable";
  const found = await app.busy(
    `Asking for the newest ${TRACK[to]} release`,
    list.lookAtTrack(environmentId, to),
  );
  if (!found.ok) {
    app.fail(found.message);
    return;
  }
  const { move } = found;
  const { command, why } = move;
  if (why !== null) {
    app.open({
      kind: "choose",
      title: `${label} stays on ${TRACK[track]} releases`,
      text: why,
      answers: [
        { key: "n", label: "Leave it", run: () => {} },
        ...(command === null
          ? []
          : [{ key: "c", label: "Copy the command", run: () => app.copy(command, "Command") }]),
      ],
    });
    return;
  }
  app.open({
    kind: "choose",
    title: `Move ${label} to ${TRACK[to]} releases?`,
    text: [
      `From ${version ?? "an unknown version"} to ${move.version}. T3 Code restarts there${interrupted(app, environmentId)}.`,
      to === "nightly"
        ? "Nightly releases come every night and are tried by few. The way back is open only once a stable release knows the changes to the database."
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      {
        key: "y",
        label: "Move it",
        run: () =>
          void app
            .busy(
              () => {
                const at = list.get().machines.find((each) => each.environmentId === environmentId);
                return `Moving ${label}  ${at?.update.running ?? ""}`.trimEnd();
              },
              list.changeTrack(environmentId, to),
            )
            .then((done) => {
              if (done.ok) app.say(`${label} has T3 Code ${move.version} now.`);
              else app.fail(done.message);
            }),
      },
    ],
  });
}
