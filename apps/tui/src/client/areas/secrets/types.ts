/** Where a machine reads secrets from instead of storing them. T3 knows one kind so far, 1Password. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";

export interface SecretSource {
  readonly id: string;
  readonly label: string;
  /** "1Password". For a kind this client does not know, T3's name of it; that one can only be removed. */
  readonly kind: string;
  /** The account of 1Password: a short name, a sign-in address or an id. null for an unknown kind. */
  readonly account: string | null;
  /** How a reference looks: `op://vault/item/field`. */
  readonly example: string;
  /** Settings that read from it, such as "Codex · OPENAI_API_KEY". Removing it empties those. */
  readonly usedBy: ReadonlyArray<string>;
}

export interface SecretsState {
  readonly loading: boolean;
  /** Why this machine reads from none, if so. */
  readonly unavailable: string | null;
  /** Why they cannot be changed here, if so. */
  readonly locked: string | null;
  readonly sources: ReadonlyArray<SecretSource>;
  /** `ThreadHandle.answerSecretFrom` works there. Only for a request of a single value. */
  readonly answersRequests: boolean;
  /** `ThreadHandle.storeSecret` takes a typed value there. */
  readonly storesTyped: boolean;
  /** `ThreadHandle.storeSecret` takes the reference of a source there. */
  readonly storesReferences: boolean;
}

export interface Secrets extends Signal<SecretsState> {
  /** `id` null adds one. A new one gets its id from the label and keeps it. */
  save(
    id: string | null,
    source: { readonly label: string; readonly account: string },
  ): Promise<Result>;
  /** Ask before, with `usedBy`. */
  remove(id: string): Promise<Result>;
  /** Has the machine read the secret once and says only whether that worked. It may ask there to unlock 1Password. */
  check(id: string, reference: string): Promise<Result>;
  close(): void;
}

export interface SecretArea {
  secrets(environmentId: EnvironmentId): Secrets;
}

export type SecretFrom =
  | { readonly value: string }
  | { readonly source: string; readonly reference: string };

/** Part of `ThreadHandle`. */
export interface SecretActions {
  /** Answers a request for one value with a stored secret. The machine reads it; this client never sees it. */
  answerSecretFrom(id: string, source: string, reference: string): Promise<Result>;
  /**
   * Puts a secret into a private file on the machine for the agent of this thread. `text` goes into the box in its place:
   * the name and where the file is. The value is on no disk here and in no conversation. `name` is like a variable's.
   */
  storeSecret(
    name: string,
    from: SecretFrom,
  ): Promise<{ readonly ok: true; readonly text: string } | Failure>;
}
