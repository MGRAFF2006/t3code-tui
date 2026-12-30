import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";

export interface CloneState {
  readonly state: "running" | "done" | "failed" | "cancelled";
  /** "Receiving files". */
  readonly step: string;
  readonly percent: number | null;
  /** The last line Git printed. */
  readonly output: string | null;
  readonly problem: string | null;
  /** The project is there from the start, but its folder is only ready when this is done. */
  readonly projectId: ProjectId | null;
  /** Where it goes. */
  readonly path: string | null;
}

/** T3 clones on by itself when this is closed. */
export interface Clone extends Signal<CloneState> {
  cancel(): Promise<Result>;
  retry(): Promise<Result>;
  close(): void;
}

export interface FoundRepository {
  /** `owner/name`. */
  readonly name: string;
  readonly provider: string;
  readonly url: string;
}

export interface CloneArea {
  /**
   * `url` is an address, `owner/name` on GitHub, or a page of a repository. `into` is the folder it goes in, else T3's
   * own place for projects; `name` its folder there, else its own name.
   */
  clone(
    environmentId: EnvironmentId,
    source: { readonly url: string; readonly into?: string; readonly name?: string },
  ): Clone;
  /** The repository with exactly this `owner/name`, on every forge that machine is signed in to. T3 has no search. */
  findRepositories(
    environmentId: EnvironmentId,
    name: string,
  ): Promise<
    { readonly ok: true; readonly repositories: ReadonlyArray<FoundRepository> } | Failure
  >;
}
