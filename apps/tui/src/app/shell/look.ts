/** How everything is shown: symbols, colours, the plain mode for a screen reader, and what is only tried on. */
import type { TerminalEvent } from "../../term/types.ts";
import type { OwnRenderer } from "../../ui/renderer.ts";
import { sourceOf } from "../colours.ts";
import { setClock } from "../format.ts";
import { hiddenIn } from "../hiding.ts";
import { createPlain, PLAIN_ROOM, PLAIN_WIDEST, type PlainParts } from "../plain.ts";
import type { Settings } from "../settings.ts";
import type { Clock, Page } from "../types.ts";

/** In plain mode what is found is said this long after the last letter. */
const WORD_MS = 600;

export function createLook(host: {
  readonly renderer: OwnRenderer;
  readonly clock: Clock;
  readonly settings: () => Settings;
  readonly columns: () => number;
  readonly redraw: (reason: "data") => void;
  readonly page: () => Page;
  /** Letters are text here. */
  readonly isTyping: () => boolean;
  readonly isFree: () => boolean;
  readonly isSaying: () => boolean;
}) {
  let parts: PlainParts = { top: 1, raised: null, box: Infinity };
  /** For plain mode: when the last letter was typed, and whether the last key moved the mark. */
  let wroteAt = -Infinity;
  let moved = false;
  const noteKey = (event: TerminalEvent) => {
    if (!host.settings().plain || event.type !== "key") return;
    moved = ["up", "down", "pageup", "pagedown"].includes(event.key);
    const isLetter = event.key === "backspace" || (event.text !== null && event.key !== "enter");
    wroteAt = isLetter ? host.clock.now() : -Infinity;
    if (!isLetter) return;
    host.clock.later(WORD_MS, () => host.redraw("data"));
  };
  const plain = createPlain(() => ({
    ...parts,
    key: host.page().key,
    grows: host.page().key.startsWith("thread:"),
    isTyping: host.isTyping(),
    isInWord: host.isTyping() && host.clock.now() - wroteAt < WORD_MS,
    isChoosing: moved,
    isNotice: host.isSaying(),
    isShell: host.isFree() && host.page().shell !== undefined,
  }));
  /** Plain mode has one column, and words need more room than the symbols they stand for. */
  const columns = (whole = host.columns()) =>
    host.settings().plain ? Math.min(whole - PLAIN_ROOM, PLAIN_WIDEST) : whole;
  let tried: Partial<Settings> | null = null;
  const configure = () => {
    const settings = host.settings();
    const shown = { ...settings, ...tried };
    setClock(settings.clock);
    host.renderer.configure({
      nerdFont: settings.symbols === "nerd",
      hide: settings.broadcast ? hiddenIn : null,
      plain: settings.plain ? plain : null,
      theme: {
        changes: settings.diffColours,
        quiet: shown.quietText,
        source: sourceOf(shown.palette),
        ...(settings.colours !== "terminal" && { assume: settings.colours }),
      },
    });
  };

  return {
    columns,
    configure,
    noteKey,
    tryOn: (wanted: Partial<Settings> | null) => {
      tried = wanted;
      configure();
    },
    /** Where the parts of the screen stand now. */
    drawn: (next: PlainParts) => {
      parts = next;
    },
  };
}
