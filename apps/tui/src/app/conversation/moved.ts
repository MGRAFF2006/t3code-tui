/** A thread that can only be read here: it goes to another machine or went there, or the access allows no more. */
import type { HandOff } from "../../client/areas/links/types.ts";
import { mayNot } from "../rights.ts";
import type { Desk } from "./types.ts";

const isGone = (state: HandOff | null): state is HandOff =>
  state?.state === "moved" || state?.state === "moving";

/** For the rule above the box. */
export function moveWords(state: HandOff | null): string | null {
  switch (state?.state) {
    case "waiting":
      return `Moves to ${state.machine} after this turn. A message keeps it here`;
    case "moving":
      return `Moving to ${state.machine}`;
    case "moved":
      return `This thread is on ${state.machine} now`;
    case "failed":
      return `It could not move to ${state.machine}. ${state.problem ?? ""}`.trim();
    default:
      return null;
  }
}

export interface Gone {
  readonly machine: string;
  /** null while it is on its way, and when it is not known where it is there. */
  readonly open: (() => void) | null;
  /** What to do instead, for the empty box. */
  readonly advice: string;
  /** Nothing that is written here gets anywhere. */
  readonly refuse: () => void;
}

/** Why nothing here can be answered, stopped or sent. null when it can. */
export const readsOnly = ({ app, ref }: Pick<Desk, "app" | "ref">): string | null =>
  mayNot(app, ref.environmentId, "orchestration:operate");

export function goneFrom({
  app,
  handle,
  ref: here,
}: Pick<Desk, "app" | "handle" | "ref">): Gone | null {
  const now = handle.get().handOff;
  if (!isGone(now)) {
    const reason = readsOnly({ app, ref: here });
    if (reason === null) return null;
    return {
      machine: "",
      open: null,
      advice: reason.replace(/\.$/u, ""),
      refuse: () => app.fail(`Nothing was sent. ${reason}`),
    };
  }
  const { machine, ref } = now;
  const isKnown =
    ref !== null &&
    app.overview().hosts.some(({ environmentId }) => environmentId === ref.environmentId);
  const open = now.state === "moved" && isKnown ? () => app.openThread(ref) : null;
  const [where, advice] =
    now.state === "moving"
      ? [`is moving to ${machine}.`, "Wait until it is there"]
      : open === null
        ? [
            `is on ${machine} now, which this terminal does not know. ^K “Pair with a machine” connects it.`,
            "^K “Pair with a machine” connects it",
          ]
        : [`is on ${machine} now. ^R opens it there.`, `Go on there: Enter opens it on ${machine}`];
  return {
    machine,
    open,
    advice,
    // Without a way to try again: ^R means opening it there, and the words say so.
    refuse: () => app.fail(`Nothing was sent, because this thread ${where}`),
  };
}
