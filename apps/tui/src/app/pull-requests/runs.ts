/** The workflow runs that dealt with an issue or a pull request, on its page. */
import type { WorkflowAboutArea } from "../../client/areas/workflows/about.ts";
import { INDENT, quiet } from "../../ui/blocks/text.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { spansWidth } from "../../ui/text/wrap.ts";
import { block, row } from "../conversation/rows.ts";
import { age } from "../format.ts";
import type { App } from "../types.ts";
import { runIcon } from "../workflows/acts.ts";
import { createRunPage } from "../workflows/run-page.ts";
import type { Piece } from "./parts.ts";

type Asked = Parameters<WorkflowAboutArea["workflowRunsAbout"]>[0];
type Answer = Awaited<ReturnType<WorkflowAboutArea["workflowRunsAbout"]>>;
export type AboutRun = Extract<Answer, { ok: true }>["runs"][number];

export interface Runs {
  readonly get: () => ReadonlyArray<AboutRun>;
  /** Asks the first time its address is known. T3 sends no word about later ones. */
  readonly look: () => void;
  readonly refresh: () => void;
  readonly close: () => void;
}

/** `about`: null while its address is not known. */
export function createRuns(app: App, about: () => Asked | null): Runs {
  let runs: ReadonlyArray<AboutRun> = [];
  let asks = 0;
  const refresh = () => {
    const wanted = about();
    if (wanted === null) return;
    asks += 1;
    const mine = asks;
    void app.client.workflowRunsAbout(wanted).then((answer) => {
      // What is there stays when a machine does not answer. The page is about something else.
      if (mine !== asks || !answer.ok) return;
      runs = answer.runs;
      app.redraw("data");
    });
  };
  return {
    get: () => runs,
    look: () => {
      if (asks === 0) refresh();
    },
    refresh,
    close: () => {
      asks = -1;
    },
  };
}

/** `Workflow  Fix the timer   Waits for you` */
export const runPieces = <About>(
  runs: ReadonlyArray<AboutRun>,
  now: number,
  about: (run: AboutRun) => About,
): ReadonlyArray<Piece<About>> =>
  runs.map((run, index) => ({
    about: about(run),
    part: {
      tight: index > 0,
      block: block(`run:${run.environmentId}:${run.id}`, (width) => {
        const right = [quiet(age(run.endedAt ?? run.startedAt, now))];
        const room = width - INDENT - 2 - spansWidth(right);
        const name = "Workflow  ";
        const title = shorten(run.title, Math.max(8, room - name.length));
        const left = room - name.length - measure(title) - 3;
        return [
          row(
            runIcon(run),
            [quiet(name), { text: title }, quiet(left < 8 ? "" : `   ${shorten(run.stage, left)}`)],
            right,
          ),
        ];
      }),
    },
  }));

export function openRun(app: App, run: AboutRun): void {
  const host = app.overview().hosts.find((each) => each.environmentId === run.environmentId);
  if (host) app.push(createRunPage(app, { host, run }));
  else app.fail("The machine of this run is not connected.");
}
