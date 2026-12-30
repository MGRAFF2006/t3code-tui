/** Links that open T3 with a text in the box. Nothing is ever sent by opening one. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Failure, ThreadRef } from "../../types.ts";
import type { PullRequestRef } from "../pulls/types.ts";

export interface PromptLink {
  readonly text: string;
  /** How many characters that nobody can see were taken out. */
  readonly hidden: number;
  /** One's own thread, or the thread that works on the pull request. */
  readonly thread: ThreadRef | null;
  /** `owner/name`, with its host unless that is GitHub, and the address it is cloned from. */
  readonly repository: { readonly name: string; readonly url: string } | null;
  /** Where that repository is worked on, used last. null when no machine has it. */
  readonly project: { readonly environmentId: EnvironmentId; readonly id: ProjectId } | null;
  readonly pullRequest: { readonly number: number; readonly ref: PullRequestRef | null } | null;
  readonly model: ModelSelection | null;
  /** One sentence when the wanted agent or model is not there. */
  readonly note: string | null;
}

export interface PromptArea {
  /** `environmentId`: the machine for a link that names no repository. */
  readPromptLink(
    link: string,
    environmentId: EnvironmentId | null,
  ): Promise<{ readonly ok: true; readonly link: PromptLink } | Failure>;
  /** `about` adds the repository and the model. Files and pieces of the text do not go along, only their names. */
  promptLink(
    text: string,
    about: {
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly model: ModelSelection | null;
    } | null,
  ): Promise<
    | {
        readonly ok: true;
        readonly link: string;
        /** A project without a remote has no address that a link could name. */
        readonly hasRepository: boolean;
      }
    | Failure
  >;
}
