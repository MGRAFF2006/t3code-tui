/** Accounts of issue trackers that stand apart from a forge, such as Linear and Jira, and which of their teams a project reads. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal } from "../../types.ts";

export interface TrackerField {
  readonly key: string;
  /** "Site", "Email". None of it is secret. */
  readonly label: string;
  readonly example: string | null;
  readonly value: string;
}

/** One account. A tracker that was never connected has one row that is not. */
export interface TrackerAccount {
  readonly id: string;
  /** "Linear" */
  readonly name: string;
  readonly workspace: string | null;
  /** `rejected`: a key is kept and does not work any more. */
  readonly state: "connected" | "not connected" | "rejected";
  readonly account: string | null;
  /** In one sentence, with what to do. */
  readonly line: string;
  /** "Personal API key" */
  readonly keyName: string;
  /** The page that makes one. */
  readonly keyPage: string | null;
  /** To ask for before the key. */
  readonly fields: ReadonlyArray<TrackerField>;
  /** What the tracker calls its parts: "team", "project". */
  readonly partName: string;
  readonly parts: ReadonlyArray<{ readonly key: string; readonly name: string }>;
  /** Projects that read from this account. New issues of agents go to the first part. */
  readonly projects: ReadonlyArray<{
    readonly projectId: ProjectId;
    readonly parts: ReadonlyArray<string>;
  }>;
  /** `connect` with `another` works for this tracker. */
  readonly takesAnother: boolean;
}

export interface TrackersState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Why nothing can be changed here, if so. */
  readonly locked: string | null;
  readonly accounts: ReadonlyArray<TrackerAccount>;
}

export interface Trackers extends Signal<TrackersState> {
  /** The tracker is asked at once, so a wrong key is refused with its words. The key is kept on the machine only. */
  connect(
    id: string,
    login: {
      readonly key: string;
      readonly fields: Readonly<Record<string, string>>;
      /** An account beside this one. */
      readonly another?: boolean;
    },
  ): Promise<Result>;
  /** Its projects read nothing from there any more. Ask before. */
  disconnect(id: string): Promise<Result>;
  /** All parts this project reads from the account, none to end it. A project reads from one account at a time. */
  bind(id: string, projectId: ProjectId, parts: ReadonlyArray<string>): Promise<Result>;
  refresh(): void;
  close(): void;
}

export interface TrackerArea {
  trackers(environmentId: EnvironmentId): Trackers;
}
