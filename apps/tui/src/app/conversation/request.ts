/** Approvals and questions above the box. The simple form, which the full conversation page may replace. */
import type { Answer, Request } from "../../client/types.ts";
import {
  answerRow,
  CHOOSE_START,
  clickedRow,
  drawRows,
  movePick,
  type PickState,
  sizedPick,
  type SheetRow,
} from "../../ui/blocks/sheet.ts";
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { KeyEvent } from "../../term/types.ts";
import type { Line } from "../../ui/types.ts";
import type { Dock } from "../types.ts";

/** Keys that arrive this soon were meant for something else. */
const GUARD_MS = 300;

type Approval = Extract<Request, { kind: "approval" }>;
type Decision = Approval["decisions"][number];

/** `y` once, `a` this session, `p` this project, `n` decline, whatever order the provider sends. */
function letterOf({ id, project }: Decision): string {
  if (project) return "p";
  if (id === "accept") return "y";
  if (id === "acceptForSession") return "a";
  return id === "decline" ? "n" : " ";
}

export interface RequestHost {
  readonly now: () => number;
  /** Both resolve once the server took the answer or refused it. */
  readonly decide: (request: Approval, decision: Decision) => Promise<unknown>;
  readonly answer: (
    request: Extract<Request, { kind: "question" }>,
    answers: Readonly<Record<string, Answer>>,
  ) => Promise<unknown>;
  readonly blocked: (reason: string) => void;
  readonly redraw: () => void;
}

export interface RequestDock {
  readonly current: () => Request | null;
  /** The newest requests of the thread. */
  readonly update: (requests: ReadonlyArray<Request>) => void;
  readonly dock: (focused: boolean, writing: boolean) => Dock | null;
  readonly key: (event: KeyEvent) => boolean;
  readonly focus: () => void;
  readonly shortKeys: () => string;
  /** The text of the box as the answer to the question that is shown. False when it takes none. */
  readonly answerInWords: (text: string) => boolean;
}

export function createRequestDock(host: RequestHost): RequestDock {
  let request: Request | null = null;
  let pick: PickState = CHOOSE_START;
  let question = 0;
  let answers: Record<string, Answer> = {};
  let readyAt = 0;
  /** An answer is on its way. Until it arrived there is no second one. */
  let answering = false;
  const once = (work: Promise<unknown>) => {
    answering = true;
    void work.finally(() => {
      answering = false;
    });
  };

  const asked = () => (request?.kind === "question" ? request.questions[question] : undefined);
  const guard = () => {
    readyAt = host.now() + GUARD_MS;
  };
  const rows = (): ReadonlyArray<SheetRow> => {
    if (request?.kind === "approval")
      return request.decisions.map((decision) =>
        answerRow(letterOf(decision), decision.label, decision.warning ?? undefined),
      );
    const now = asked();
    if (!now) return [];
    const chosen = answers[now.id]?.selected ?? [];
    return now.options.map((option, index) => ({
      ...answerRow(
        String(index + 1),
        option.label,
        option.description === option.label ? undefined : option.description,
      ),
      bold: chosen.includes(option.value),
      ...(now.multiple && chosen.includes(option.value) && { icon: icon("done") }),
    }));
  };

  const advance = () => {
    if (request?.kind !== "question") return;
    if (question + 1 < request.questions.length) {
      question += 1;
      pick = CHOOSE_START;
    } else once(host.answer(request, answers));
    host.redraw();
  };
  const choose = (index: number) => {
    if (request === null || answering) return;
    if (request.blocked !== null) {
      host.blocked(request.blocked);
      return;
    }
    if (request.kind === "approval") {
      const decision = request.decisions[index];
      if (decision) once(host.decide(request, decision));
      return;
    }
    const now = asked();
    const option = now?.options[index];
    if (!now || !option) return;
    const before = answers[now.id]?.selected ?? [];
    const selected = !now.multiple
      ? [option.value]
      : before.includes(option.value)
        ? before.filter((value) => value !== option.value)
        : [...before, option.value];
    answers = { ...answers, [now.id]: { selected, text: "" } };
    if (now.multiple) host.redraw();
    else advance();
  };

  const linesAbove = (width: number, writing: boolean): ReadonlyArray<Line> => {
    if (request?.kind === "approval") {
      const { detail, reason, loading, blocked } = request;
      return [
        ...(loading ? paragraph("The details have not arrived yet.", width, { style: QUIET }) : []),
        ...(detail
          ? paragraph(detail, width, {
              style: writing ? QUIET : { bold: true },
              symbol: icon("running", QUIET),
            })
          : []),
        ...(reason && !writing ? paragraph(reason, width, { style: QUIET }) : []),
        ...(blocked ? paragraph(blocked, width, { style: { ink: "woke" } }) : []),
      ];
    }
    const now = asked();
    return now ? paragraph(now.text, width, { style: { bold: true } }) : [];
  };

  return {
    current: () => request,
    update: (requests) => {
      const next = requests[0] ?? null;
      if (next?.id !== request?.id) {
        pick = CHOOSE_START;
        question = 0;
        answers = {};
        guard();
      }
      request = next;
    },
    focus: guard,
    shortKeys: () =>
      rows()
        .map(({ before }) => before?.[0]?.text.trim() ?? "")
        .filter(Boolean)
        .join(" "),
    answerInWords: (text) => {
      const now = asked();
      if (!now?.freeText || request?.kind !== "question") return false;
      if (request.blocked !== null) {
        host.blocked(request.blocked);
        return true;
      }
      answers = { ...answers, [now.id]: { selected: [], text } };
      advance();
      return true;
    },
    key: (event) => {
      if (event.ctrl || event.alt || event.key === "escape" || event.key === "tab") return false;
      if (host.now() < readyAt) return true;
      const count = rows().length;
      if (event.key === "up" || event.key === "down") {
        pick = movePick(pick, count, event.key === "up" ? -1 : 1);
        host.redraw();
        return true;
      }
      if (event.key === "enter") {
        const now = asked();
        if (pick.mark !== null) choose(pick.mark);
        else if (now?.multiple && (answers[now.id]?.selected.length ?? 0) > 0) advance();
        return true;
      }
      if (request?.kind === "approval") {
        const index = request.decisions.findIndex((each) => letterOf(each) === event.key);
        if (index < 0) return false;
        choose(index);
        return true;
      }
      const number = Number(event.key);
      if (!Number.isInteger(number) || number < 1 || number > count) return false;
      choose(number - 1);
      return true;
    },
    dock: (focused, writing) => {
      if (request === null) return null;
      const approval = request.kind === "approval";
      const total = request.kind === "question" ? request.questions.length : 1;
      const answersShown = !(writing && approval);
      return {
        title: [
          icon(approval ? "approval" : "input", { bold: true }),
          inked(approval ? " Pending Approval" : " Awaiting Input", "needs", { bold: true }),
          { text: request.kind === "approval" ? `  ${request.title}` : "" },
          quiet(total > 1 ? `  ${question + 1} of ${total}` : ""),
        ],
        height: (width) => {
          const above = linesAbove(width, writing).length;
          return answersShown ? above + 1 + rows().length : above;
        },
        draw: (surface) => {
          const all = linesAbove(surface.width, writing);
          const list = answersShown ? rows() : [];
          // The answers always have their place. A long command gives way and says so.
          const room = Math.max(1, surface.height - (answersShown ? list.length + 1 : 0));
          const shown = all.length > room ? all.slice(0, Math.max(1, room - 1)) : all;
          shown.forEach((line, y) => surface.line(y, line));
          if (all.length > room && room > 1)
            surface.text(3, room - 1, [quiet(`… ${all.length - shown.length} more lines`)]);
          if (!answersShown) return;
          const y = Math.min(all.length, room) + 1;
          pick = sizedPick(pick, list.length, Math.max(1, surface.height - y));
          drawRows(
            surface.sub({ x: 0, y, width: surface.width, height: surface.height - y }),
            pick,
            list,
            {
              focused,
              empty: "",
              onWheel: () => {},
              onClick: (index) => {
                pick = clickedRow(pick, index);
                choose(index);
              },
            },
          );
        },
      };
    },
  };
}
