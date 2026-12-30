/** Conversations people had with an agent outside of T3, and the prices T3 counts with. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure } from "../../types.ts";

export interface EarlierFolder {
  readonly path: string;
  readonly title: string;
  /**
   * The project T3 has for this folder. null when `takeOverEarlier` has to make one. T3 does not say how many of the
   * conversations are threads already.
   */
  readonly projectId: ProjectId | null;
  /** "Claude", "Codex", "Pi". */
  readonly agents: ReadonlyArray<string>;
  readonly conversations: number;
  readonly lastAt: number | null;
}

export interface EarlierArea {
  /** Looks through what the agents of that machine keep on its disk. Takes seconds. The newest folder first. */
  earlierSessions(environmentId: EnvironmentId): Promise<
    | {
        readonly ok: true;
        readonly folders: ReadonlyArray<EarlierFolder>;
        /** There is more than T3 looked at. */
        readonly cut: boolean;
      }
    | Failure
  >;
  /**
   * Makes threads of the conversations in one folder, and a project first where there is none. The agents keep their own
   * copies. Those that are there already are left alone, so doing it again is harmless. Can take a minute.
   */
  takeOverEarlier(
    environmentId: EnvironmentId,
    path: string,
  ): Promise<
    | {
        readonly ok: true;
        readonly projectId: ProjectId;
        readonly taken: number;
        /** Empty, broken or here already. */
        readonly skipped: number;
      }
    | Failure
  >;
  /** Has the machine fetch the newest prices of the models. The costs in `usage` follow when it is refreshed. */
  refreshPrices(environmentId: EnvironmentId): Promise<
    | {
        readonly ok: true;
        readonly models: number;
        /** T3 asks its source once a minute at most, so this can be a moment ago. */
        readonly fetchedAt: number | null;
      }
    | Failure
  >;
}
