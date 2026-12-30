/** How one agent of a machine is set up: its name, its program, keys and variables, and its models. And adding another one. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Failure, ForgetResult, Result, Signal } from "../../types.ts";

/** What a secret is now. Its value never comes here. `source` is one of `client.secrets`. */
export type KeptSecret =
  | { readonly kind: "none" }
  | { readonly kind: "stored" }
  | { readonly kind: "reference"; readonly source: string; readonly reference: string };

export type NewSecret =
  | { readonly value: string }
  | { readonly source: string; readonly reference: string };

export interface AgentField {
  /** `displayName`, `config.binaryPath`, `environment.CODEX_API_KEY` … */
  readonly id: string;
  readonly label: string;
  readonly explanation: string | null;
  /** What it is when it stays empty, or an example. */
  readonly example: string | null;
  /** What a switch or a choice is when nobody chose. An empty text is always the usual one. */
  readonly usual?: string | boolean;
  readonly kind:
    | { readonly type: "text"; readonly value: string }
    | { readonly type: "switch"; readonly value: boolean }
    | {
        readonly type: "choice";
        readonly value: string;
        readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>;
      }
    /** Set with `setSecret`. */
    | {
        readonly type: "secret";
        readonly now: KeptSecret;
        /** Whether it may name a secret of a source instead of holding one. */
        readonly takesReference: boolean;
      };
  /** Why it cannot be changed, if so. */
  readonly locked: string | null;
}

/** A variable the agent's program gets, besides those that have a field. */
export interface AgentVariable {
  readonly name: string;
  /** A secret is stored apart and never shown again. */
  readonly secret: boolean;
  /** Only of one that is no secret. */
  readonly value: string;
  readonly now: KeptSecret;
}

export interface AgentModel {
  readonly id: string;
  readonly name: string;
  readonly favorite: boolean;
  /** Not offered when somebody chooses a model. */
  readonly hidden: boolean;
  /** Added by hand: it can be removed, and is always offered. */
  readonly own: boolean;
}

export interface AgentSettingsState {
  readonly loading: boolean;
  /** The agent is gone, for example. */
  readonly problem: string | null;
  readonly name: string;
  /** "Claude Code" for an agent called "Work". */
  readonly program: string;
  readonly fields: ReadonlyArray<AgentField>;
  /** What stands behind the program on its command line. null for an agent that takes none. */
  readonly arguments: ReadonlyArray<string> | null;
  readonly variables: ReadonlyArray<AgentVariable>;
  /** In T3's order: favourites, then those offered, then the hidden ones. */
  readonly models: ReadonlyArray<AgentModel>;
  readonly canAddModels: boolean;
  /** To ask before `remove`. An agent that is always there is only set back. */
  readonly removal: {
    readonly question: string;
    readonly consequence: string;
    readonly onlyResets: boolean;
  } | null;
  /** Projects where it is on or off whatever the machine says. The others do as `ProviderInfo.enabled`. */
  readonly inProjects: ReadonlyArray<{ readonly projectId: ProjectId; readonly on: boolean }>;
  /** Why nothing can be changed here, if so. */
  readonly locked: string | null;
}

/** A change starts the agent's program again for the next turn. */
export interface AgentSettings extends Signal<AgentSettingsState> {
  /** Empty text takes the setting away, so that the usual value counts. */
  set(field: string, value: string | boolean): Promise<Result>;
  /** null takes it away. */
  setSecret(field: string, secret: NewSecret | null): Promise<Result>;
  setArguments(values: ReadonlyArray<string>): Promise<Result>;
  /**
   * `before` is the name of the one to change, null for a new one. Without `to` a stored secret stays, but
   * then its name has to stay as well.
   */
  setVariable(
    before: string | null,
    variable: { readonly name: string; readonly secret: boolean; readonly to?: NewSecret },
  ): Promise<Result>;
  removeVariable(name: string): Promise<Result>;
  setFavorite(model: string, on: boolean): Promise<Result>;
  setHidden(models: ReadonlyArray<string>, hidden: boolean): Promise<Result>;
  /** Within its part: the favourites, those offered or the hidden ones. */
  moveModel(model: string, to: "up" | "down"): Promise<Result>;
  /** By the id the agent knows it by. `name` empty shows the id. */
  addModel(model: { readonly id: string; readonly name: string }): Promise<Result>;
  removeModel(model: string): Promise<Result>;
  /** null does as the machine says again. */
  setInProject(projectId: ProjectId, on: boolean | null): Promise<Result>;
  /** `note`: what is left on that machine. */
  remove(): Promise<ForgetResult>;
  close(): void;
}

export interface AgentKind {
  /** Goes into `addAgent`. */
  readonly id: string;
  readonly name: string;
  readonly note: string | null;
  /** A free name to begin with, such as "Claude 2". */
  readonly suggestedName: string;
}

export interface AgentSettingsArea {
  agentSettings(environmentId: EnvironmentId, id: ProviderInstanceId): AgentSettings;
  /** What `addAgent` can add there. Empty while the machine is not connected. */
  agentKinds(environmentId: EnvironmentId): Promise<ReadonlyArray<AgentKind>>;
  /**
   * Another agent beside those that are there: a second account of the same program has its own sign-in then. It is on at
   * once and signed in with `signInAgent`. Give it a home of its own in its settings where the program needs one.
   */
  addAgent(
    environmentId: EnvironmentId,
    agent: { readonly kind: string; readonly name: string },
  ): Promise<{ readonly ok: true; readonly id: ProviderInstanceId } | Failure>;
}
