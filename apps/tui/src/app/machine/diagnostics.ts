/** How the T3 Code of a machine is doing, and the programs it started. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  Diagnostics,
  DiagnosticsProcess,
  DiagnosticsState,
} from "../../client/areas/diagnostics/types.ts";
import { inWords, stepInWords } from "../../client/areas/diagnostics/same.ts";
import type { Host } from "../../client/types.ts";
import type { Part } from "../../ui/blocks/reading.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import { spansWidth } from "../../ui/text/wrap.ts";
import type { Line, Span } from "../../ui/types.ts";
import { block, folded, row } from "../conversation/rows.ts";
import { sizeOf } from "../files/kinds.ts";
import { age, count, running } from "../format.ts";
import type { Piece } from "../reader.ts";
import type { App } from "../types.ts";
import { createMachinePage, type MachinePage } from "./page.ts";

export type About =
  | { readonly kind: "fold"; readonly id: string }
  | { readonly kind: "process"; readonly process: DiagnosticsProcess }
  | { readonly kind: "text" };
export type DiagnosticsPage = MachinePage<Diagnostics, About>;

const TEXT: About = { kind: "text" };
const DAY = 86_400_000;
const FULL = 0.9;
const percent = (share: number) => `${Math.round(share * 100)} %`;

const part = (
  key: string,
  about: About,
  lines: (width: number) => ReadonlyArray<Line>,
  more: Partial<Part> = {},
): Piece<About> => ({ about, part: { block: block(key, lines), ...more } });
const heading = (words: string) =>
  part(`heading:${words}`, TEXT, () => [row(null, [bold(words)])], { markable: false });

/** The words give way to what stands at the right. */
const lineOf = (
  symbol: Span | null,
  text: string,
  right: ReadonlyArray<Span>,
  width: number,
  indent = 0,
) =>
  row(
    symbol,
    [
      {
        text:
          " ".repeat(indent) + shorten(text, Math.max(8, width - 6 - indent - spansWidth(right))),
      },
    ],
    right,
  );

function sentence(state: DiagnosticsState, name: string, now: number): Piece<About> {
  const { load, problem } = state;
  const recent = <A extends { readonly lastAt?: number; readonly at?: number }>(
    all: ReadonlyArray<A>,
  ) => all.filter((each) => now - (each.lastAt ?? each.at ?? 0) < DAY);
  const failures = recent(state.failures).reduce((sum, each) => sum + each.count, 0);
  const errors = recent(state.warnings).filter(({ level }) => level === "error").length;
  const wrong = [
    ...(load && load.memoryUsed > load.memoryTotal * FULL ? ["its memory is nearly full"] : []),
    ...(load?.cpu != null && load.cpu > FULL ? ["it has more to compute than it can"] : []),
    ...(failures > 0 ? [`${count(failures, "thing")} failed in the last day`] : []),
    ...(errors > 0 ? [`${count(errors, "error")} in its log`] : []),
  ];
  return part("sentence", TEXT, (width) => {
    if (problem !== null) return paragraph(problem, width, { symbol: icon("failed") });
    return wrong.length === 0
      ? paragraph([bold(`${name} is fine`)], width, { symbol: icon("done") })
      : paragraph([bold(name), { text: `: ${wrong.join(", ")}` }], width, {
          symbol: icon("limited"),
        });
  });
}

const notMeasured = (key: string, why: string) =>
  part(key, TEXT, (width) => paragraph(`Not measured. ${why}`, width, { style: QUIET }));

function loadPiece({ load, unmeasured }: DiagnosticsState): ReadonlyArray<Piece<About>> {
  if (unmeasured.load !== null) return [notMeasured("load", unmeasured.load)];
  if (load === null) return [];
  const { cpu, cpus, memoryUsed, memoryTotal } = load;
  const isFull = memoryUsed > memoryTotal * FULL;
  const memory = `${sizeOf(memoryUsed)} of ${sizeOf(memoryTotal)}`;
  return [
    part("load", TEXT, () => [
      row(null, [
        quiet("Processor  "),
        { text: cpu === null ? "measuring" : `${percent(cpu)} of ${cpus}` },
      ]),
      row(null, [quiet("Memory     "), isFull ? inked(memory, "woke") : { text: memory }]),
    ]),
  ];
}

export function diagnosticPieces(
  state: DiagnosticsState,
  about: {
    readonly host: Host | null;
    readonly now: number;
    readonly folds: { readonly isOpen: (id: string) => boolean };
  },
): ReadonlyArray<Piece<About>> {
  const { host, now, folds } = about;
  if (state.loading)
    return [part("loading", TEXT, (width) => paragraph("Loading", width, { style: QUIET }))];
  const fold = (id: string, line: string, right: string, more: string, index: number) =>
    part(
      id,
      { kind: "fold", id },
      (width) => [
        lineOf(folded(folds.isOpen(id)), line, [quiet(right)], width),
        ...(folds.isOpen(id) ? paragraph(more, width) : []),
      ],
      { tight: index === 0 || !folds.isOpen(id) },
    );
  const { failures, warnings, slowest, processes, unmeasured } = state;
  return [
    sentence(state, host?.label ?? "This machine", now),
    ...loadPiece(state),
    ...(failures.length === 0 ? [] : [heading("What failed")]),
    ...failures.map(({ id, name, cause, count: times, lastAt }, index) =>
      fold(
        `failure:${id}`,
        inWords(cause),
        `${times}×  ${age(lastAt, now).padStart(4)}`,
        `${cause}\nWhere: ${name}`,
        index,
      ),
    ),
    ...(warnings.length === 0 ? [] : [heading("Warnings")]),
    ...warnings.map(({ id, level, message, at, count: times }, index) =>
      fold(
        `warning:${id}`,
        message.split("\n")[0]!,
        `${times > 1 ? `${times}×  ` : ""}${level.padStart(7)}  ${age(at, now).padStart(4)}`,
        message,
        index,
      ),
    ),
    ...(slowest.length === 0 ? [] : [heading("What took long")]),
    ...slowest.map(({ name, ms, at }, index) =>
      fold(
        `slow:${name}:${at}`,
        stepInWords(name),
        `${(ms / 1_000).toFixed(1)} s  ${age(at, now).padStart(4)}`,
        `Where: ${name}`,
        index,
      ),
    ),
    ...(processes.length === 0 && unmeasured.processes === null
      ? []
      : [heading("Programs T3 Code started")]),
    ...(unmeasured.processes === null ? [] : [notMeasured("processes", unmeasured.processes)]),
    ...processes.map((process, index) => {
      const { pid, startedAt, name, depth, cpu, memory } = process;
      const numbers = `${running(startedAt, now).padStart(8)}${percent(cpu).padStart(7)}${sizeOf(memory).padStart(9)}`;
      return part(
        `process:${pid}:${startedAt}`,
        { kind: "process", process },
        (width) => [lineOf(null, name, [{ text: numbers }], width, depth * 2)],
        { tight: true, stop: index === 0 },
      );
    }),
  ];
}

/** Rows that somebody looks at stay where they are. A new one comes behind the one it follows. */
export function inKnownOrder(
  known: ReadonlyArray<string>,
  processes: ReadonlyArray<DiagnosticsProcess>,
): ReadonlyArray<DiagnosticsProcess> {
  const keyOf = ({ pid, startedAt }: DiagnosticsProcess) => `${pid}:${startedAt}`;
  const left = new Map(processes.map((process) => [keyOf(process), process]));
  const order = known.flatMap((key) => {
    const process = left.get(key);
    return process ? [process] : [];
  });
  processes.forEach((process, index) => {
    if (known.includes(keyOf(process))) return;
    const before = processes[index - 1];
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, process);
  });
  return order;
}

export function createDiagnosticsPage(app: App, environmentId: EnvironmentId): DiagnosticsPage {
  let known: ReadonlyArray<string> = [];
  return createMachinePage<DiagnosticsState, Diagnostics, About>(app, environmentId, {
    place: "diagnostics",
    title: "Diagnostics",
    open: (id) => {
      known = [];
      return app.client.diagnostics(id);
    },
    pieces: (state, about) => {
      const processes = inKnownOrder(known, state.processes);
      known = processes.map(({ pid, startedAt }) => `${pid}:${startedAt}`);
      return diagnosticPieces({ ...state, processes }, about);
    },
    enter: (about, folds) => {
      if (about.kind === "fold") folds.toggle(about.id);
    },
    enterWords: (about) => (about.kind === "fold" ? "open" : null),
    kinds: (about) => [...(about?.kind === "process" ? ["process"] : []), "diagnostics"],
    hints: ["process.stop", "diagnostics.copy", "app.menu"],
    foot: (about) => (about?.kind === "process" ? [{ text: about.process.command }] : []),
    right: ({ readAt }, now) => {
      if (readAt === null) return [];
      const since = age(readAt, now);
      return [quiet(since === "now" ? "read just now" : `read ${since} ago`)];
    },
    copy: ({ report }) => app.copy(report, "Report"),
  });
}

export function stopProcess(app: App, page: DiagnosticsPage): void {
  const about = page.about();
  if (about?.kind !== "process") return;
  const { pid, startedAt, name, command } = about.process;
  const stop = (how: "interrupt" | "kill") =>
    void app.act(() => page.live().signal(pid, startedAt, how), {
      say: how === "kill" ? `${name} is ended.` : `${name} was asked to end.`,
    });
  app.open({
    kind: "choose",
    title: `Stop ${name} on ${page.host()?.label ?? "this machine"}?`,
    text: `${shorten(command, 200)}\nWhat it started ends with it. T3 Code does not say which thread it belongs to: if it is an agent, that thread loses the turn it works on.`,
    answers: [
      { key: "1", label: "Ask it to end", run: () => stop("interrupt") },
      {
        key: "2",
        label: "End it at once",
        note: "it cannot save anything",
        run: () => stop("kill"),
      },
      { key: "n", label: "Let it go on", run: () => {} },
    ],
  });
}
