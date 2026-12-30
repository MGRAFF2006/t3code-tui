/** On which machine a new thread starts when a project is on several. Every app of T3 keeps this for itself. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Result, Signal } from "../../types.ts";

/** `manual`: never chosen by itself. */
export type PlacementWeight = "prefer" | "normal" | "less" | "manual";

export interface Placement {
  readonly on: boolean;
  readonly machines: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly weight: PlacementWeight;
    /** Its owner said that it is not always on. It is only chosen when no other machine can. */
    readonly oftenOffline: boolean;
  }>;
}

export interface PlacementArea {
  readonly placement: Signal<Placement>;
  readonly setPlacement: (change: {
    readonly on?: boolean;
    readonly weights?: Readonly<Record<EnvironmentId, PlacementWeight>>;
  }) => Promise<Result>;
  /**
   * The machine with the most free CPU and memory that has the same repository and the model's agent ready. null: stay
   * with the chosen one, also because it is off. Asks every machine for its load first, up to five seconds.
   */
  readonly placeThread: (
    from: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId },
    model: ModelSelection | null,
  ) => Promise<{ readonly environmentId: EnvironmentId; readonly projectId: ProjectId } | null>;
}
