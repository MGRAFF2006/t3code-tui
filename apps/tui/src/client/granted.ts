/** What this client may do on a machine, in T3's words. The server decides again each time. */
import { sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import type { Atoms } from "./atoms.ts";

type Scope = Parameters<typeof sessionGrantsScope>[1];

export function grantedOn(
  atoms: Atoms,
  /** `registry.get`, or that of an atom, which follows it then. */
  get: <A>(atom: Atom.Atom<A>) => A,
  environmentId: EnvironmentId,
): {
  /** It comes a moment later than the rest. Until then nothing is granted, and nothing is refused either. */
  readonly known: boolean;
  readonly may: (...scopes: ReadonlyArray<Scope>) => boolean;
} {
  const answer = get(atoms.session.sessionStateAtom(environmentId));
  const session = AsyncResult.getOrElse(answer, () => null);
  return {
    known: !AsyncResult.isInitial(answer),
    may: (...scopes) =>
      session !== null && scopes.every((scope) => sessionGrantsScope(session, scope)),
  };
}
