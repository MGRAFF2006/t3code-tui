/** Machines that 0.2.1 connected over SSH and then used in plain http: says so once, and changes it after a yes. */
import type { InClear } from "../../client/areas/known/types.ts";
import { whenCalm } from "../calm.ts";
import type { App } from "../types.ts";
import { knownIn } from "./known.ts";

const TOLD = "in-clear-told";
const told = (app: App): ReadonlyArray<string> => (app.kept.read(TOLD) ?? "").split("\n");

export const inClear = (app: App, environmentId: string): InClear | null =>
  knownIn(app)
    .get()
    .inClear.find((machine) => machine.environmentId === environmentId) ?? null;

export function openInClear(app: App, { environmentId, name, address }: InClear): void {
  app.open({
    kind: "choose",
    title: `Use ${name} through SSH?`,
    text: `You connected it over SSH, but this program uses ${address}, where others in that network can read along.`,
    answers: [
      {
        key: "y",
        label: "Use SSH from now on",
        note: "signs in anew and ends the old sign-in, drafts stay",
        run: () =>
          void app
            .busy(`Signing in to ${name} through SSH`, knownIn(app).toTunnel(environmentId))
            .then((moved) => {
              if (moved.ok) app.say(moved.note ?? `${name} is used through SSH now.`);
              else app.fail(moved.message);
            }),
      },
      { key: "n", label: "Leave it", note: "^K “Environments” has it still", run: () => {} },
    ],
  });
}

/** At the start. One that was asked about is not asked about again. */
export function askAboutClear(app: App): void {
  const next = () => {
    const before = told(app);
    return knownIn(app)
      .get()
      .inClear.find(({ environmentId }) => !before.includes(environmentId));
  };
  whenCalm(
    app,
    () => next() !== undefined,
    () => {
      const machine = next()!;
      app.kept.write(TOLD, [...told(app), machine.environmentId].join("\n"));
      openInClear(app, machine);
    },
  );
}
