/** Files, skills and commands for the box of a new thread. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Project } from "../../client/types.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import { richNow } from "../conversation/pieces.ts";
import { createSuggesting, type Suggesting } from "../conversation/suggestions.ts";
import type { App } from "../types.ts";

export interface Named {
  /** null while there is no project or model to ask. */
  readonly now: () => Suggesting | null;
  readonly close: () => void;
}

/** They belong to the project and the model that stand on the page, and are made again when one of them changes. */
export function createNamed(
  app: App,
  box: {
    readonly about: () => {
      readonly project: Project | null;
      readonly model: ModelSelection | null;
    };
    readonly line: () => LineState;
    readonly change: (line: LineState) => void;
    readonly submit: () => void;
  },
): Named {
  let made: { readonly about: string; readonly suggesting: Suggesting } | null = null;
  const close = () => {
    made?.suggesting.close();
    made = null;
  };
  return {
    close,
    now: () => {
      const { project, model } = box.about();
      if (!project || !model) {
        close();
        return null;
      }
      const { environmentId, id: projectId } = project;
      const about = `${environmentId}:${projectId}:${model.instanceId}:${model.model}`;
      if (made?.about === about) return made.suggesting;
      close();
      const suggesting = createSuggesting({
        box: { line: box.line, mode: () => null, rich: richNow, change: box.change },
        isNew: true,
        // Files are named from the top of the project, so they are the same ones in a new worktree.
        start: () => app.client.suggest({ environmentId, projectId, model }),
        isAsked: () => false,
        submit: box.submit,
        redraw: () => app.redraw(),
      });
      made = { about, suggesting };
      suggesting.follow();
      return suggesting;
    },
  };
}
