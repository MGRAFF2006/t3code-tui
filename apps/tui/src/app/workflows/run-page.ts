/** One run of a workflow: what it asks, its steps, and what came out. */
import type { WorkflowQuestion, WorkflowStep } from "../../client/areas/workflows/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import { spansWidth } from "../../ui/text/wrap.ts";
import type { Line, Span } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { block, row } from "../conversation/rows.ts";
import { age, count, moment, running } from "../format.ts";
import { markdownLines } from "../pull-requests/parts.ts";
import { createReader, type Piece } from "../reader.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { answer, type Run, runIcon } from "./acts.ts";
import { workflowsOf } from "./known.ts";

export type About =
  | { readonly kind: "question"; readonly question: WorkflowQuestion }
  | { readonly kind: "thread"; readonly ref: ThreadRef }
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "text" };

export interface RunPage extends Page {
  readonly run: () => Run;
  /** An address the marked part is about, or the run itself. */
  readonly url: () => string | null;
  readonly thread: () => ThreadRef | null;
}

const TEXT: About = { kind: "text" };
const STEP: Readonly<Record<WorkflowStep["state"], Span>> = {
  running: icon("working"),
  completed: icon("done"),
  failed: icon("failed"),
};
const SECOND = 1_000;

const piece = (
  key: string,
  about: About,
  lines: (width: number) => ReadonlyArray<Line>,
  more: Partial<Part> = {},
): Piece<About> => ({ about, part: { block: block(key, lines), ...more } });
const heading = (words: string) =>
  piece(`heading:${words}`, TEXT, () => [row(null, [bold(words)])], { markable: false });
const linkAbout = (ref: ThreadRef | null, url: string | null): About =>
  ref ? { kind: "thread", ref } : url === null ? TEXT : { kind: "link", url };

function stepPiece(step: WorkflowStep, index: number, now: number): Piece<About> {
  const { name, state, attempts, detail, result, startedAt, endedAt, thread } = step;
  return piece(
    `step:${index}`,
    linkAbout(thread, null),
    (width) => {
      const right = [
        quiet(
          [
            attempts > 1 ? `try ${attempts}` : "",
            thread ? "thread" : "",
            running(startedAt, endedAt ?? now),
          ]
            .filter(Boolean)
            .join("  "),
        ),
      ];
      const room = Math.max(8, width - 6 - spansWidth(right));
      const more = detail ?? result;
      return [
        row(STEP[state], [{ text: shorten(name, room) }], right),
        ...(more === null ? [] : paragraph(more.split("\n")[0]!, width, { style: QUIET })),
      ];
    },
    { tight: index === 0 || (detail ?? result) === null },
  );
}

export function createRunPage(app: App, start: Run): RunPage {
  const { host } = start;
  const open = app.client.workflowRun(host.environmentId, start.run.id);
  const stop = open.subscribe(() => app.redraw("data"));
  let known: {
    readonly of: unknown;
    readonly second: number;
    readonly pieces: ReadonlyArray<Piece<About>>;
  } | null = null;

  const run = (): Run => {
    const listed = workflowsOf(app, host.environmentId)
      .get()
      .runs.find((each) => each.id === start.run.id);
    return { host, run: open.get().details?.run ?? listed ?? start.run };
  };
  const make = (now: number): ReadonlyArray<Piece<About>> => {
    const { run: one } = run();
    const { details, loading, problem } = open.get();
    const { about, stage, startedAt, endedAt, resumesAt } = one;
    const steps = details?.steps ?? [];
    const result = details?.result ?? one.result;
    const touched = details?.touched ?? [];
    return [
      piece("state", linkAbout(null, about?.url ?? null), (width) => [
        ...paragraph([{ text: stage }], width, {
          symbol: runIcon(one) ?? undefined,
          right: [
            quiet(
              endedAt === null
                ? `since ${running(startedAt, now)}`
                : `${age(endedAt, now)}, took ${running(startedAt, endedAt)}`,
            ),
          ],
        }),
        ...(about === null ? [] : paragraph(`About ${about.title}`, width, { style: QUIET })),
        ...(resumesAt === null
          ? []
          : paragraph(`Goes on by itself: ${moment(resumesAt, now)}`, width, { style: QUIET })),
      ]),
      ...one.questions.map((question) =>
        piece(
          `question:${question.name}`,
          { kind: "question", question },
          (width) => [
            ...paragraph([bold(question.title)], width, {
              symbol: icon("input"),
              right: [quiet(age(question.askedAt, now))],
            }),
            ...(question.body === null ? [] : markdownLines(question.body, width)),
            ...question.links.flatMap(({ label, url }) =>
              paragraph([{ text: label, style: { underline: true, link: url } }], width),
            ),
          ],
          { stop: true },
        ),
      ),
      ...(problem === null
        ? []
        : [piece("problem", TEXT, (width) => paragraph([inked(problem, "failed")], width))]),
      ...(loading
        ? [piece("loading", TEXT, (width) => paragraph("Loading", width, { style: QUIET }))]
        : []),
      ...(result === null
        ? []
        : [
            heading("Result"),
            piece("result", TEXT, (width) => markdownLines(result, width), {
              tight: true,
              stop: true,
            }),
          ]),
      ...(steps.length === 0
        ? []
        : [heading("Steps"), ...steps.map((step, index) => stepPiece(step, index, now))]),
      ...(touched.length === 0
        ? []
        : [
            heading("What it touched"),
            ...touched.map(({ title, url, thread, state }, index) =>
              piece(
                `touched:${index}`,
                linkAbout(thread, url),
                () => [row(null, [{ text: title }], state === null ? undefined : [quiet(state)])],
                { tight: true },
              ),
            ),
          ]),
    ];
  };
  const pieces = () => {
    const { run: of } = run();
    const now = app.clock.now();
    // Only what still works counts seconds.
    const second = of.endedAt === null ? Math.floor(now / SECOND) : 0;
    const from = open.get();
    if (known?.of !== from || known.second !== second)
      known = { of: from, second, pieces: make(now) };
    return known.pieces;
  };
  const enter = () => {
    const now = about();
    if (now?.kind === "question") answer(app, run(), now.question);
    else if (now?.kind === "thread") app.openThread(now.ref, { over: true });
    else if (now?.kind === "link") browse(app, now.url);
  };
  const { about, body, moves } = createReader(app, { pieces, enter, copied: "Text" });

  return {
    key: `run:${host.environmentId}:${start.run.id}`,
    run,
    url: () => {
      const now = about();
      return now?.kind === "link" ? now.url : (run().run.about?.url ?? null);
    },
    thread: () => {
      const now = about();
      if (now?.kind === "thread") return now.ref;
      return now?.kind === "question" ? now.question.thread : null;
    },
    title: () => ({ text: run().run.title || start.run.workflow, where: start.run.workflow }),
    places: () => ["run", "read"],
    marked: () => ["run"],
    hints: (): ReadonlyArray<HintEntry> => {
      const now = about();
      const words =
        now === null || now.kind === "text" ? null : now.kind === "question" ? "answer" : "open";
      return [
        "page.step",
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        ...(now?.kind !== "question" && run().run.questions.length > 0 ? ["run.answer"] : []),
        "app.menu",
        "page.back",
      ];
    },
    status: () => {
      const steps = open.get().details?.steps;
      const many = (state: WorkflowStep["state"]) =>
        steps?.filter((step) => step.state === state).length ?? 0;
      const { run: listed } = run();
      // The details of a run come without its counts.
      const failed = steps ? many("failed") : listed.failed;
      const done = steps ? many("completed") + failed : listed.done;
      return {
        left: [],
        right: [quiet(`${count(done, "step")} done${failed > 0 ? `, ${failed} failed` : ""}`)],
      };
    },
    body,
    moves,
    foot: () => [],
    ticking: () => run().run.endedAt === null,
    close: () => {
      stop();
      open.close();
    },
  };
}
