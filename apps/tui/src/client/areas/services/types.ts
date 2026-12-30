/** Services a machine asks besides its agents: those that write short texts, and those that know how much of a limit is left. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Failure, Result, Signal } from "../../types.ts";
import type { KeptSecret, NewSecret } from "../agent-settings/types.ts";

export interface Service<Kind extends string> {
  readonly id: string;
  readonly kind: Kind;
  /** What it is called in a list: its own name, or that of the service or host. */
  readonly name: string;
  /** Its own name alone. Empty when it has none. */
  readonly label: string;
  readonly address: string;
  readonly key: KeptSecret;
  readonly on: boolean;
  /** Why the last look at it failed. Only of a source of limits. */
  readonly problem: string | null;
}

export interface ServicesState<Kind extends string> {
  readonly loading: boolean;
  /** Why nothing can be changed here, if so. */
  readonly locked: string | null;
  readonly items: ReadonlyArray<Service<Kind>>;
}

export interface NewService<Kind extends string> {
  readonly kind: Kind;
  readonly address: string;
  /** May be empty. */
  readonly label: string;
  /**
   * Without it a kept key stays, but only for the same address: T3 never sends a key to another one. The key of an
   * unprotected service is left out as well.
   */
  readonly key?: NewSecret;
}

interface Services<Kind extends string> extends Signal<ServicesState<Kind>> {
  /** `id` null adds one. The kind of one that is there does not change. */
  save(id: string | null, service: NewService<Kind>): Promise<Result>;
  setOn(id: string, on: boolean): Promise<Result>;
  remove(id: string): Promise<Result>;
  close(): void;
}

/** An OpenAI-compatible service, or Anthropic. */
export type GeneratorKind = "openaiCompatible" | "anthropic";
/** A CLIProxyAPI hub, or an address that answers with quotas in T3's format. */
export type LimitSourceKind = "cliproxy" | "http";

export type GeneratorService = Service<GeneratorKind>;
export type GeneratorsState = ServicesState<GeneratorKind>;
export type LimitSourcesState = ServicesState<LimitSourceKind>;

/** They write titles, commit messages and the like. Threads never run on them. Saving asks the service for its models first. */
export interface Generators extends Services<GeneratorKind> {
  /** A model answers a tiny prompt, which proves key and address. This costs a fraction of a cent. `model` is the one that answered. */
  test(id: string): Promise<{ readonly ok: true; readonly model: string | null } | Failure>;
}

/** What they know shows up in `client.usage`. A broken one says why in `problem`, not when it is saved. */
export type LimitSources = Services<LimitSourceKind>;

/** A known service, so that only its key has to be entered. */
export interface GeneratorPreset {
  readonly name: string;
  readonly kind: GeneratorKind;
  /** Empty for one of your own: ask for it. */
  readonly address: string;
  readonly needsKey: boolean;
}

/** A model that writes texts, for the settings that take one: `selection` goes into `Settings.set`. */
export interface GeneratorModel {
  readonly selection: ModelSelection;
  readonly label: string;
  /** The name of the generator. */
  readonly service: string;
}

export interface ServiceArea {
  generatorPresets(): Promise<ReadonlyArray<GeneratorPreset>>;
  generators(environmentId: EnvironmentId): Generators;
  /**
   * The models of all generators that are on. For the settings "Text generation model" and "Source control writer model",
   * beside `modelsFor`. A generator that does not answer is in `problems`, the others are there all the same.
   */
  generatorModels(environmentId: EnvironmentId): Promise<{
    readonly models: ReadonlyArray<GeneratorModel>;
    readonly problems: ReadonlyArray<string>;
  }>;
  limitSources(environmentId: EnvironmentId): LimitSources;
}
