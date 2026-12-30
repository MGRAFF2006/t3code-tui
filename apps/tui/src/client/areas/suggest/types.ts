import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Signal, ThreadRef } from "../../types.ts";

export interface Suggestion {
  readonly id: string;
  readonly kind:
    | "file"
    | "folder"
    | "skill"
    | "command"
    | "thread"
    | "project"
    | "model"
    | "pull request";
  readonly label: string;
  readonly description: string;
  /** Replaces the text from `start` to `end`. */
  readonly insert: string;
}

export interface Suggestions {
  /** What was typed when these were looked up. They come a moment later, so take one only while the box still says this. */
  readonly text: string;
  readonly cursor: number;
  /** null when nothing at the cursor asks for suggestions. */
  readonly at: { readonly start: number; readonly end: number; readonly query: string } | null;
  readonly items: ReadonlyArray<Suggestion>;
  readonly pending: boolean;
  readonly problem: string | null;
}

/** Follows a box: `@` files, folders, threads, projects and models, `#` pull requests, `$` skills, `/` the agent's own commands and skills. */
export interface Suggester extends Signal<Suggestions> {
  /** After every change of the text or the cursor. */
  update(text: string, cursor: number): void;
  close(): void;
}

export type SuggestTarget =
  | ThreadRef
  | {
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly model: ModelSelection;
    };

export interface SuggestArea {
  suggest(target: SuggestTarget): Suggester;
}
