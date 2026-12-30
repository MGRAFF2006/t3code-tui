/** Which workflow runs dealt with an issue or a pull request. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure } from "../../types.ts";
import type { IssueRef } from "../issues/types.ts";
import type { PullRequestRef } from "../pulls/types.ts";
import type { WorkflowRun } from "./types.ts";

export interface WorkflowAboutArea {
  /**
   * The runs that are about it or touched it, on every connected machine with workflows, the newest first. None is no
   * failure. `url` is that of the issue or pull request. Asks once; ask again when its page is refreshed.
   */
  workflowRunsAbout(
    item: { readonly url: string } & (
      | { readonly issue: IssueRef }
      | { readonly pullRequest: PullRequestRef }
    ),
  ): Promise<
    | {
        readonly ok: true;
        readonly runs: ReadonlyArray<WorkflowRun & { readonly environmentId: EnvironmentId }>;
      }
    | Failure
  >;
}
