/**
 * What the agent asks for and nobody may read along, such as a password. It lives in this module until T3 has it: no
 * draft, no undo of the box, no message. Everything that is drawn gets dots instead.
 */
import type { SecretRequest } from "../../client/areas/asks/types.ts";
import type { TerminalEvent } from "../../term/types.ts";
import {
  createLine,
  lineIsEmpty,
  type LineState,
  lineText,
  updateLine,
} from "../../ui/blocks/line.ts";
import type { PageLine } from "../types.ts";

const DOT = "•";
/** The list of fields says that something is there, not how long it is. */
const FILLED = DOT.repeat(8);
const NONE = { pieces: [] };

/** The same line with a dot for each letter. Nothing in it leads back to the text. */
const masked = (line: LineState): LineState => ({
  ...line,
  document: { ...NONE, text: DOT.repeat(line.document.text.length) },
  undo: null,
  redo: null,
  copied: null,
  group: null,
});

export interface SecretFields {
  readonly start: (request: SecretRequest | null) => void;
  readonly at: () => number;
  readonly goTo: (index: number) => void;
  /** What stands behind the name of a field. */
  readonly shown: (index: number) => string;
  /** The line for the field the cursor is in. */
  readonly line: () => Pick<PageLine, "state" | "placeholder" | "change"> | null;
  /** Letters, cursor and paste. False for what is no text. */
  readonly type: (event: TerminalEvent) => boolean;
  /** Shows the letters of the secret in this field, or hides them again. */
  readonly reveal: () => void;
  /** null when what is typed here is no secret. */
  readonly revealed: () => boolean | null;
  /** The first field that still needs something, or -1. */
  readonly missing: () => number;
  readonly isLast: () => boolean;
  readonly values: () => Readonly<Record<string, string>>;
}

export function createSecretFields(): SecretFields {
  let request: SecretRequest | null = null;
  let lines: Array<LineState> = [];
  let at = 0;
  let isShown = false;

  const field = () => request?.fields[at];
  return {
    start: (next) => {
      request = next;
      lines = next?.fields.map(() => createLine()) ?? [];
      at = 0;
      isShown = false;
    },
    at: () => at,
    goTo: (index) => {
      isShown = false;
      at = Math.max(0, Math.min(lines.length - 1, index));
    },
    shown: (index) => {
      const line = lines[index];
      const own = request?.fields[index];
      if (!line || !own) return "";
      if (lineIsEmpty(line)) return own.optional ? "optional" : "";
      return own.secret ? FILLED : lineText(line);
    },
    line: () => {
      const line = lines[at];
      const own = field();
      if (!line || !own) return null;
      return {
        state: own.secret && !isShown ? masked(line) : line,
        placeholder: own.placeholder ?? (own.secret ? "Type or paste it here" : own.label),
        // Only the size of the line comes from outside. Letters go through `type`, which knows the real text.
        change: ({ width, maxRows, top }) => {
          lines[at] = { ...line, width, maxRows, top };
        },
      };
    },
    type: (event) => {
      const line = lines[at];
      if (!line) return false;
      const step = updateLine(line, event);
      if (step.handled) lines[at] = step.state;
      return step.handled;
    },
    reveal: () => {
      isShown = !isShown;
    },
    revealed: () => (field()?.secret ? isShown : null),
    missing: () =>
      request?.fields.findIndex(
        ({ optional }, index) => !optional && lineText(lines[index]!).trim() === "",
      ) ?? -1,
    isLast: () => at === lines.length - 1,
    values: () =>
      Object.fromEntries(
        (request?.fields ?? []).flatMap(({ name }, index) => {
          const text = lineText(lines[index]!);
          return text === "" ? [] : [[name, text]];
        }),
      ),
  };
}
