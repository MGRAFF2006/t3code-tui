/** Agents that speak the Agent Client Protocol: finding one in its registry, adding it, and the sessions it kept by itself. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

export interface RegistryAgent {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  /** Who made it. Anybody can publish there, so it belongs on the screen before it is added. */
  readonly authors: ReadonlyArray<string>;
  readonly website: string | null;
  /** It is on that machine already. */
  readonly added: boolean;
}

/** A session the agent kept outside of T3, for one project. */
export interface AgentSession {
  readonly id: string;
  readonly title: string;
  /** null when the agent does not say. */
  readonly at: number | null;
  /** The thread that took it over. */
  readonly thread: ThreadRef | null;
  /** Its messages are not all in that thread. Taking it over again brings them. */
  readonly unfinished: boolean;
}

export interface AgentSessionsState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly sessions: ReadonlyArray<AgentSession>;
  /** `loadMore` brings older ones. */
  readonly more: boolean;
  /** Why none can be taken over, if so: not every agent can load one again. */
  readonly cannotTake: string | null;
  readonly canRemove: boolean;
  /** The one that is being taken over or removed. */
  readonly busy: string | null;
}

export interface AgentSessions extends Signal<AgentSessionsState> {
  loadMore(): Promise<Result>;
  /** Makes a thread of it, or finishes one. Can take a minute. */
  take(id: string): Promise<{ readonly ok: true; readonly ref: ThreadRef } | Failure>;
  /** The agent deletes its own copy. Only one that no thread took over. Ask before: nobody can bring it back. */
  remove(id: string): Promise<Result>;
  refresh(): Promise<Result>;
  close(): void;
}

export interface AcpArea {
  /** An empty query lists all. The machine asks the registry, which takes a moment the first time. */
  registryAgents(
    environmentId: EnvironmentId,
    query: string,
  ): Promise<{ readonly ok: true; readonly agents: ReadonlyArray<RegistryAgent> } | Failure>;
  /**
   * Downloads the agent on that machine, checks it, and adds it. It is a program of somebody else: ask before. Can take a
   * minute. Goes on with `signInAgent` like every other one.
   */
  addRegistryAgent(
    environmentId: EnvironmentId,
    agentId: string,
  ): Promise<{ readonly ok: true; readonly id: ProviderInstanceId } | Failure>;
  /** One that is on the machine already, by its command. */
  addCommandAgent(
    environmentId: EnvironmentId,
    agent: {
      readonly name: string;
      readonly command: string;
      readonly arguments: ReadonlyArray<string>;
    },
  ): Promise<{ readonly ok: true; readonly id: ProviderInstanceId } | Failure>;
  /** Only for an agent of this kind whose `ProviderInfo.keepsSessions` is true. */
  agentSessions(
    environmentId: EnvironmentId,
    id: ProviderInstanceId,
    projectId: ProjectId,
  ): AgentSessions;
}
