/** Draws what the agent waits for above the box. What would run can always be read in full: it scrolls. */
import { choiceRule } from "../../client/areas/asks/choice.ts";
import { INDENT, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon, type SymbolName } from "../../ui/icons.ts";
import { measure } from "../../ui/text/cells.ts";
import { clean } from "../../ui/text/clean.ts";
import type { Block, Line, Span, Style, Surface } from "../../ui/types.ts";
import type { Dock } from "../types.ts";
import { hiddenIn } from "../hiding.ts";
import { guestLines, isUnknown, unknownLines } from "./guest.ts";
import { offerLines } from "./offer.ts";
import type { Asked, Choice } from "./request-types.ts";

/** How far the upper part is scrolled. Drawing says how far it can go. */
export interface Scroll {
  top: number;
  most: number;
  page: number;
  /** First visible row of the answers, when there are more than fit. */
  choices: number;
}

export interface RequestView {
  readonly request: Asked;
  /** What an edit would change. null when T3 does not know it. */
  readonly change: Block | "loading" | null;
  readonly offerTitle: string;
  /** The subagent that asks. */
  readonly from: string | null;
  /** How many more wait behind it. */
  readonly others: number;
  readonly step: number;
  readonly choices: ReadonlyArray<Choice>;
  /** The answer in the person's own words, when they came back to it. */
  readonly typed: string;
  readonly mark: number | null;
  readonly focused: boolean;
  /** Words stand in the box, so the answers of an approval step aside. */
  readonly typing: boolean;
  readonly sending: boolean;
  readonly closed: string | null;
  /** The screen shows dots for keys, addresses and the like. */
  readonly isHiding: boolean;
  readonly scroll: Scroll;
  readonly onChoose: (index: number) => void;
  readonly onScroll: (rows: number) => void;
}

const WHEEL_ROWS = 2;
const LEAST_ABOVE = 2;

const symbolOf = (title: string): SymbolName | null =>
  /command/iu.test(title) ? "running" : /change/iu.test(title) ? "changed" : null;

/** Characters somebody could hide something with. They are drawn as visible signs. */
const hides = (text: string) => {
  const plain = text.replace(/[\n\t]/gu, "");
  return clean(plain) !== plain;
};

/** Nobody should believe they have read what they allow. */
const changeLines = (change: RequestView["change"], width: number): ReadonlyArray<Line> => {
  if (change === "loading") return paragraph("Loading the change", width, { style: QUIET });
  if (change !== null) return change.lines(width);
  return paragraph(
    "T3 does not show the change before it is made. ^D shows it afterwards.",
    width,
    { style: QUIET },
  );
};

function above(view: RequestView, width: number): ReadonlyArray<Line> {
  const { request, typed, change } = view;
  if (isUnknown(request)) return unknownLines(request.kind, width);
  if (request.kind === "guest") return guestLines(request, width);
  if (request.kind === "offer") return offerLines(request.offer, width);
  if (request.kind === "plan") return [];
  if (request.kind === "question") {
    const now = request.questions[view.step];
    if (!now) return [];
    const rule = [choiceRule(now), now.mayBeNone ? "Enter alone means none of these" : null]
      .filter(Boolean)
      .join(". ");
    return [
      ...paragraph(now.text, width, { style: { bold: true } }),
      ...(rule === "" ? [] : paragraph(rule, width, { style: QUIET })),
      ...(typed === "" ? [] : paragraph(typed, width, { symbol: icon("done") })),
    ];
  }
  if (request.kind === "secret")
    return [
      ...paragraph(request.reason, width),
      ...(request.url && !request.reason.includes(request.url)
        ? paragraph(request.url, width)
        : []),
      ...paragraph(request.note, width, { style: QUIET }),
    ];
  if (request.kind === "feedback") {
    const withConversation = view.choices[view.mark ?? -1]?.answer === "send with conversation";
    const text = (withConversation ? request.conversation : null) ?? request.text;
    return paragraph(text, width);
  }
  const { detail, reason, loading, title } = request;
  const dim = view.typing;
  if (loading)
    return paragraph("What it wants to do has not arrived yet.", width, { style: QUIET });
  const symbol = symbolOf(title);
  return [
    ...(detail
      ? paragraph(detail, width, {
          style: dim ? QUIET : { bold: true },
          symbol: symbol ? icon(symbol, QUIET) : undefined,
        })
      : paragraph("The agent did not say what exactly.", width, { style: QUIET })),
    ...(reason && !dim ? paragraph(reason, width, { style: QUIET }) : []),
    ...(symbol === "changed" && !dim ? changeLines(change, width) : []),
  ];
}

const textOf = ({ spans }: Line) => spans.map(({ text }) => text).join("");

/** Nobody should allow what they cannot see without knowing it. */
function hiddenWords(view: RequestView, asked: ReadonlyArray<Line>): string | null {
  if (!view.isHiding) return null;
  const rows = [
    titleOf(view)
      .map(({ text }) => text)
      .join(""),
    ...asked.map(textOf),
    ...view.choices.map(({ label, note = "" }) => `${label} ${note}`),
  ];
  const parts = hiddenIn(rows).filter(({ goesOn }) => !goesOn).length;
  if (parts === 0) return null;
  const those = parts === 1 ? "1 part of it is" : `${parts} parts of it are`;
  return `${those} hidden by broadcast mode. ^K “Broadcast mode” leads to the setting.`;
}

/** Always in sight, between what is asked and the answers. */
function warnings(
  view: RequestView,
  asked: ReadonlyArray<Line>,
  width: number,
): ReadonlyArray<Line> {
  const { request, closed } = view;
  const hidden = hiddenWords(view, asked);
  const texts = [
    ...(hidden === null ? [] : [hidden]),
    ...("blocked" in request && request.blocked ? [request.blocked] : []),
    ...(closed ? [closed] : []),
    ...((request.kind === "approval" && request.detail && hides(request.detail)) ||
    (request.kind === "guest" && hides(request.text))
      ? ["It contains characters that cannot be seen. They are shown as · and �."]
      : []),
  ];
  return texts.flatMap((text) =>
    paragraph(text, width, { style: { ink: "woke" }, symbol: icon("limited") }),
  );
}

interface ChoiceRow {
  readonly index: number;
  readonly line: Line;
}

/** A note stands behind its answer, all notes in one column, or below it when there is no room. */
function choiceRows(view: RequestView, width: number): Array<ChoiceRow> {
  const { choices, mark } = view;
  // Dim keys do nothing yet.
  const off = view.sending || !view.focused || view.closed !== null;
  const labels = Math.max(0, ...choices.map(({ label }) => measure(label)));
  const switches = choices.some(({ chosen }) => chosen !== undefined);
  const before = INDENT + 3 + (switches ? 2 : 0);
  const beside = choices.every(
    ({ note }) => note === undefined || before + labels + 1 + measure(note) < width,
  );
  return choices.flatMap(({ key, label, note, warning, chosen }, index) => {
    const marked = index === mark;
    const style: Style = off ? QUIET : marked || chosen ? { bold: true } : {};
    const start: ReadonlyArray<Span> = [
      { text: "   " },
      { text: `${key || " "}  `, style: off ? QUIET : { bold: true } },
      ...(switches ? [chosen ? icon("done", { bold: true }) : { text: " " }, { text: " " }] : []),
    ];
    const noteStyle: Style = warning ? { ink: "woke" } : QUIET;
    const rest = " ".repeat(before);
    const words = paragraph([{ text: label, style }], width - before + INDENT);
    const rows: Array<Line> = words.map((line, at) => ({
      gutter: before,
      spans: [...(at === 0 ? start : [{ text: rest }]), ...line.spans.slice(1)],
    }));
    if (note !== undefined && beside) {
      const [first] = rows;
      rows[0] = {
        ...first!,
        spans: [
          ...first!.spans,
          { text: " ".repeat(labels - measure(label) + 1) },
          { text: note, style: noteStyle },
        ],
      };
    } else if (note !== undefined)
      for (const line of paragraph([{ text: note, style: noteStyle }], width - before + INDENT))
        rows.push({ gutter: before, spans: [{ text: rest }, ...line.spans.slice(1)] });
    return rows.map((line) => ({ index, line }));
  });
}

function titleOf({ request, step, from, offerTitle }: RequestView): ReadonlyArray<Span> {
  const name = (symbol: SymbolName, words: string) => [
    icon(symbol, { bold: true }),
    inked(` ${words}`, "needs", { bold: true }),
    ...(from === null ? [] : [{ text: `  ${from}`, style: { bold: true } }]),
  ];
  if (isUnknown(request)) return name("input", "Request");
  if (request.kind === "guest")
    return [...name("input", "Guest Request"), { text: `  ${request.name}` }];
  if (request.kind === "offer")
    return [...name("input", "The agent asks"), { text: `  ${offerTitle}` }];
  if (request.kind === "plan") return name("plan", "Plan Ready");
  if (request.kind === "approval")
    return [...name("approval", "Pending Approval"), { text: `  ${request.title}` }];
  if (request.kind === "secret")
    return [...name("input", "Secret Needed"), { text: `  ${request.label}` }];
  if (request.kind === "feedback")
    return [...name("input", "Report to the T3 team"), { text: `  ${request.title}` }];
  const { length } = request.questions;
  return [
    ...name("input", "Awaiting Input"),
    ...(length > 1 ? [quiet(`  ${step + 1} of ${length}`)] : []),
  ];
}

export function drawRequest(view: RequestView): Dock {
  const { request, typing, focused, scroll, onChoose, onScroll } = view;
  // Words for an approval need what they answer, but not the keys.
  const answers = !(typing && request.kind === "approval");
  let hidden = 0;

  const parts = (width: number, most: number) => {
    const top = above(view, width);
    const middle = warnings(view, top, width);
    const rows = answers ? choiceRows(view, width) : [];
    const gap = rows.length > 0 && top.length + middle.length > 0 ? 1 : 0;
    const fixed = middle.length + gap;
    const forRows = Math.min(
      rows.length,
      Math.max(1, most - fixed - Math.min(top.length, LEAST_ABOVE)),
    );
    const forTop = Math.max(0, Math.min(top.length, most - fixed - forRows));
    return { top, middle, rows, gap, forTop, forRows };
  };

  return {
    title: titleOf(view),
    // The title gives way in a narrow window, and how many wait has to be seen.
    get right(): ReadonlyArray<Span> {
      const more = view.others > 0 ? [quiet(`${view.others} more after this`)] : [];
      const gap = more.length > 0 ? [{ text: "   " }] : [];
      if (hidden > 0)
        return [
          ...more,
          ...gap,
          inked(`↓ ${hidden} more ${hidden === 1 ? "line" : "lines"}`, "needs"),
          ...(focused ? [{ text: "  Space", style: { bold: true } }] : []),
        ];
      return scroll.most > 0 ? [...more, ...gap, quiet(`↑ ${scroll.top} above`)] : more;
    },
    height: (width, most) => {
      const { top, middle, gap, forTop, forRows } = parts(width, most);
      scroll.most = top.length - forTop;
      scroll.page = Math.max(1, forTop - 1);
      scroll.top = Math.min(scroll.top, scroll.most);
      hidden = scroll.most - scroll.top;
      return forTop + middle.length + gap + forRows;
    },
    draw: (surface: Surface) => {
      const { width, height } = surface;
      const { top, middle, rows, gap, forTop, forRows } = parts(width, height);
      surface.selectable({ x: 0, y: 0, width, height });
      surface.hit({ x: 0, y: 0, width, height }, (event) => {
        if (event.action === "wheel-up") onScroll(-WHEEL_ROWS);
        else if (event.action === "wheel-down") onScroll(WHEEL_ROWS);
        else return false;
        return true;
      });
      [...top.slice(scroll.top, scroll.top + forTop), ...middle].forEach((line, y) =>
        surface.line(y, line),
      );
      const from = forTop + middle.length + gap;
      const markedRow = rows.findIndex(({ index }) => index === view.mark);
      const last = rows.findLastIndex(({ index }) => index === view.mark);
      if (markedRow >= 0)
        scroll.choices = Math.max(
          Math.min(scroll.choices, markedRow),
          Math.min(markedRow, last - forRows + 1),
        );
      scroll.choices = Math.max(0, Math.min(scroll.choices, rows.length - forRows));
      rows.slice(scroll.choices, scroll.choices + forRows).forEach(({ index, line }, at) => {
        const y = from + at;
        const marked = index === view.mark;
        surface.line(y, marked ? { ...line, paper: "marked" } : line);
        if (marked) surface.text(0, y, [icon("bar")]);
        surface.hit({ x: 0, y, width, height: 1 }, (event) => {
          if (event.action !== "press" || event.button !== "left") return false;
          onChoose(index);
          return true;
        });
      });
      const below = rows.length - scroll.choices - forRows;
      if (below > 0)
        surface.text(width - 1 - measure(`↓ ${below}`), from + forRows - 1, [quiet(`↓ ${below}`)]);
    },
  };
}
