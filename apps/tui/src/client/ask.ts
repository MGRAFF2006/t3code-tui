/** One question to a server: its answer, or why there is none. */
import {
  type AtomCommand,
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import { done, errorSentence, failure, notConnected } from "./errors.ts";
import type { Failure, Result, ThreadRef } from "./types.ts";

export interface Asker {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly hostLabel: (environmentId: EnvironmentId) => string;
}

export type Answer<A> = { readonly ok: true; readonly value: A } | Failure;

export async function ask<Input, A, E>(
  { registry, hostLabel, atoms }: Asker,
  command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>,
  environmentId: EnvironmentId,
  input: Input,
  fallback: string,
): Promise<Answer<A>> {
  const host = hostLabel(environmentId);
  if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
    return failure(notConnected(host));
  const result = await runAtomCommand(
    registry,
    command,
    { environmentId, input },
    { reportFailure: false },
  );
  if (result._tag === "Success") return { ok: true, value: result.value };
  return failure(
    isAtomCommandInterrupted(result)
      ? notConnected(host)
      : errorSentence(squashAtomCommandFailure(result), host, fallback),
  );
}

/** A shared query read once, from its cache while that is fresh. */
export async function askQuery<A, E>(
  { registry, hostLabel, atoms }: Asker,
  query: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  environmentId: EnvironmentId,
  fallback: string,
): Promise<Answer<A>> {
  const host = hostLabel(environmentId);
  if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
    return failure(notConnected(host));
  const result = await executeAtomQuery(registry, query, { reportFailure: false });
  if (result._tag === "Success") return { ok: true, value: result.value };
  return failure(
    isAtomCommandInterrupted(result)
      ? notConnected(host)
      : errorSentence(squashAtomCommandFailure(result), host, fallback),
  );
}

/** Only whether it worked. */
export async function act<Input, A, E>(
  ...question: Parameters<typeof ask<Input, A, E>>
): Promise<Result> {
  const answer = await ask(...question);
  return answer.ok ? done : answer;
}

const ARRIVAL_MS = 10_000;

/** Waits until a new thread is in the list. It exists by then; opening it works either way, only its title may come later. */
export const arrived = ({ atoms, registry }: Asker, ref: ThreadRef) =>
  new Promise<void>((resolve) => {
    const shellAtom = atoms.threadShells.threadShellAtom(ref);
    const finish = () => {
      clearTimeout(limit);
      stop();
      resolve();
    };
    // oxlint-disable-next-line effecttsgo/global-timers -- the edge between atoms and the interface
    const limit = setTimeout(finish, ARRIVAL_MS);
    const stop = registry.subscribe(shellAtom, (shell) => {
      if (shell !== null) queueMicrotask(finish);
    });
    if (registry.get(shellAtom) !== null) finish();
  });
