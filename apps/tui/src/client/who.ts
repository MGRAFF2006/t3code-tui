/** Which T3 Code answers at an address. Everybody may ask that, and nothing secret goes there before it is known. */
import { fetchRemoteEnvironmentDescriptor } from "@t3tools/client-runtime/environment";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { Asker } from "./ask.ts";

export interface Answer {
  readonly environmentId: string;
  readonly label: string;
  /** The version of what the two speak with each other. */
  readonly protocol: number;
}

const PATIENCE_MS = 5_000;

/** null when nobody answers in time. */
export function createWhoIs({
  atoms,
  registry,
}: Asker): (address: string) => Promise<Answer | null> {
  const ask = createRuntimeCommand(atoms.runtime, {
    label: "tui:who-is-there",
    execute: (httpBaseUrl: string) =>
      fetchRemoteEnvironmentDescriptor({ httpBaseUrl }).pipe(
        Effect.timeoutOption(PATIENCE_MS),
        Effect.map(
          Option.map(({ environmentId, label, orchestrationProtocolVersion }): Answer => ({
            environmentId,
            label,
            protocol: orchestrationProtocolVersion ?? 1,
          })),
        ),
      ),
  });
  return async (address) => {
    const answer = await runAtomCommand(registry, ask, address, {
      reportFailure: false,
      reportDefect: false,
    });
    return answer._tag === "Success" ? Option.getOrNull(answer.value) : null;
  };
}
