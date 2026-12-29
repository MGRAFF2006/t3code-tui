import {
  codePointKey,
  controlKey,
  keypadKey,
  letterKey,
  modifiers,
  named,
  NO_MODIFIERS,
  rxvtArrow,
  tildeKey,
  typed,
} from "./keys.ts";
import { csiReply, stringReplies, type Reply } from "./replies.ts";
import type { KeyEvent } from "./types.ts";

export interface MouseReport {
  readonly type: "mouse-report";
  /** Button and modifier bits as in xterm's SGR encoding. */
  readonly code: number;
  readonly released: boolean;
  readonly x: number;
  readonly y: number;
}

export type InputToken =
  | KeyEvent
  | MouseReport
  | { readonly type: "paste"; readonly text: string }
  | { readonly type: "focus"; readonly focused: boolean }
  | { readonly type: "reply"; readonly reply: Reply };

/**
 * What an unfinished piece at the end of the input might become. `introducer` is Esc and one more character, which a
 * person can type as well.
 */
export type Unfinished = "escape" | "introducer" | "sequence" | "string" | "character" | "paste";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const MAX_STRING = 1 << 20;

// Input is kept as one character per byte, so that a sequence or a UTF-8 character may be split anywhere.
const CSI = /\x1b\[([<-?]*)([\d:;]*)([ -/]*)([@-~])/y;
const CSI_UNFINISHED = /\x1b\[[0-?]*[ -/]*$/y;
const RXVT = /\x1b\[(\d+)([$^@])/y;
const PLAIN = /[^\x00-\x1f\x7f]+/y;
/** The rest of a sequence whose Esc was already taken for the key. Nobody types these within one read. */
const TAIL = /^(?:\[[0-?]*[ -/]*[@-~]|\[[?<>]|O[A-DFHP-S]|\]\d+;|P(?:>\||[01][$+]r)|_G)/;

const utf8 = (bytes: string) => Buffer.from(bytes, "latin1").toString("utf8");

/** Line breaks become `\n`. Everything else a terminal could obey is removed. */
export function cleanPaste(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

/** How many bytes at the end begin a UTF-8 character that is not complete yet. */
function unfinishedCharacter(bytes: string): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const code = bytes.charCodeAt(bytes.length - back);
    if (code < 0x80) return 0;
    if (code >= 0xc0) {
      const length = code >= 0xf0 ? 4 : code >= 0xe0 ? 3 : 2;
      return length > back ? back : 0;
    }
  }
  return 0;
}

export class InputParser {
  private buffer = "";
  private at = 0;
  private paste: Array<string> | null = null;
  private escapeTaken = false;
  /** Set once we know that Backspace itself sends the other code. */
  ctrlBackspace = false;
  private readonly emit: (token: InputToken) => void;
  /** Set while the input ends in the middle of something. Call `giveUp` if nothing follows. */
  unfinished: Unfinished | null = null;

  private readonly console: boolean;

  /** The Linux console sends Esc and Tab for Shift+Tab. Elsewhere they are two keys. */
  constructor(emit: (token: InputToken) => void, console = false) {
    this.emit = emit;
    this.console = console;
  }

  feed(bytes: Uint8Array): void {
    const chunk = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
    this.buffer += this.escapeTaken && TAIL.test(chunk) ? `\x1b${chunk}` : chunk;
    this.escapeTaken = false;
    this.run();
  }

  /** The rest did not come in time: a lone Esc is the key, half an answer is dropped. */
  giveUp(): void {
    const what = this.unfinished;
    const rest = this.buffer;
    this.buffer = "";
    this.unfinished = null;
    if (what === "escape" || what === "introducer") {
      this.emit(named("escape"));
      this.escapeTaken = rest.length === 1;
      for (const character of rest.slice(1)) this.emit(typed(character));
    } else if (what === "paste") {
      this.endPaste(rest);
    }
  }

  private run(): void {
    this.unfinished = null;
    this.at = 0;
    while (this.at < this.buffer.length) {
      this.unfinished = this.paste === null ? this.step() : this.pasteStep();
      if (this.unfinished !== null) break;
    }
    this.buffer = this.buffer.slice(this.at);
    if (this.unfinished === null && this.paste !== null) this.unfinished = "paste";
  }

  private match(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at;
    return pattern.exec(this.buffer);
  }

  private step(): Unfinished | null {
    const code = this.buffer.charCodeAt(this.at);
    if (code === 0x1b) return this.escape();
    if (code < 0x20 || code === 0x7f) {
      this.at++;
      const held = { ...NO_MODIFIERS, ctrl: true };
      this.emit(code === 8 && this.ctrlBackspace ? named("backspace", held) : controlKey(code));
      return null;
    }
    const bytes = this.match(PLAIN)![0];
    const atEnd = this.at + bytes.length === this.buffer.length;
    const keep = atEnd ? unfinishedCharacter(bytes) : 0;
    this.text(utf8(bytes.slice(0, bytes.length - keep)));
    this.at += bytes.length - keep;
    return keep > 0 ? "character" : null;
  }

  /** ASCII one key at a time, since each may be a command. Other text stays together as the input method sent it. */
  private text(text: string): void {
    for (const part of text.match(/[ -~]|[^ -~\u0080-\u009f�]+/g) ?? []) this.emit(typed(part));
  }

  private escape(): Unfinished | null {
    const rest = this.buffer.length - this.at;
    if (rest === 1) return "escape";
    const next = this.buffer[this.at + 1]!;
    if (next === "[") return this.csi(rest);
    if (next === "O") return this.ss3(rest);
    if (next === "]" || next === "P" || next === "_") {
      if (rest === 2) return "introducer";
      const third = this.buffer[this.at + 2]!;
      const expected = next === "]" ? /\d/ : next === "P" ? /[\d>!]/ : /G/;
      if (expected.test(third)) return this.string(next);
    }
    if (next === "\t" && this.console) {
      this.at += 2;
      this.emit(named("tab", { ...NO_MODIFIERS, shift: true }));
      return null;
    }
    // Esc and then a letter, however fast. Never Alt: over SSH the two cannot be told apart.
    return this.takeEscape();
  }

  private takeEscape(): null {
    this.at++;
    this.emit(named("escape"));
    return null;
  }

  private ss3(rest: number): Unfinished | null {
    if (rest === 2) return "introducer";
    const letter = this.buffer[this.at + 2]!;
    const key = letterKey(letter, NO_MODIFIERS) ?? rxvtArrow(letter, "ctrl") ?? keypadKey(letter);
    if (key === null) return this.takeEscape();
    this.at += 3;
    this.emit(key);
    return null;
  }

  private csi(rest: number): Unfinished | null {
    const third = this.buffer[this.at + 2];
    if (third === "[") {
      const letter = this.buffer[this.at + 3];
      if (letter === undefined) return "sequence";
      // The Linux console sends F1 to F5 like this.
      if (letter < "A" || letter > "E") return this.takeEscape();
      this.at += 4;
      this.emit(named(`f${letter.charCodeAt(0) - 64}`));
      return null;
    }
    if (third === "M") {
      if (rest < 6) return "sequence";
      const [code, x, y] = [3, 4, 5].map((offset) => this.buffer.charCodeAt(this.at + offset) - 32);
      this.at += 6;
      this.emit({
        type: "mouse-report",
        code: (code! & 3) === 3 && code! < 32 ? code! & ~3 : code!,
        released: (code! & 3) === 3 && code! < 32,
        x: x! - 1,
        y: y! - 1,
      });
      return null;
    }
    const rxvt = this.match(RXVT);
    if (rxvt !== null) {
      this.at += rxvt[0].length;
      const held = { ...NO_MODIFIERS, ctrl: rxvt[2] !== "$", shift: rxvt[2] !== "^" };
      this.key(tildeKey(Number(rxvt[1]), held));
      return null;
    }
    const found = this.match(CSI);
    if (found !== null) {
      this.at += found[0].length;
      this.sequence(found[0], found[1]!, found[2]!, found[3]!, found[4]!);
      return null;
    }
    if (this.match(CSI_UNFINISHED) !== null) return rest === 2 ? "introducer" : "sequence";
    if (rest > 2 && !/[0-?]/.test(third!)) return this.takeEscape();
    // Broken off by something else: skip what belonged to it.
    this.at += 2;
    while (/[ -?]/.test(this.buffer[this.at] ?? "")) this.at++;
    return null;
  }

  private key(event: KeyEvent | null): void {
    if (event !== null) this.emit(event);
  }

  private sequence(
    whole: string,
    prefix: string,
    parameters: string,
    middle: string,
    final: string,
  ) {
    if (whole === PASTE_START) {
      this.paste = [];
      return;
    }
    if (prefix === "<" && (final === "M" || final === "m")) {
      const [code = 0, x = 1, y = 1] = parameters.split(";").map(Number);
      this.emit({ type: "mouse-report", code, released: final === "m", x: x - 1, y: y - 1 });
      return;
    }
    const reply = csiReply(prefix, parameters, middle, final);
    if (reply !== null) {
      this.emit({ type: "reply", reply });
      return;
    }
    if (prefix !== "" || middle !== "") {
      this.emit({ type: "reply", reply: { kind: "unknown", bytes: whole.slice(1) } });
      return;
    }
    const fields = parameters.split(";");
    const first = Number.parseInt(fields[0] ?? "", 10) || 0;
    // Letting a key go, should another program have left such reports on.
    if ((fields[1] ?? "").endsWith(":3")) return;
    if (final === "~") {
      if (first === 27 && fields.length >= 3)
        this.key(codePointKey(Number(fields[2]), modifiers(fields[1])));
      else if (first !== 201) this.key(tildeKey(first, modifiers(fields[1])));
    } else if (final === "u") this.kittyKey(fields);
    else if (final === "Z") this.emit(named("tab", { ...NO_MODIFIERS, shift: true }));
    else if (parameters === "" && (final === "I" || final === "O"))
      this.emit({ type: "focus", focused: final === "I" });
    else this.key(letterKey(final, modifiers(fields[1])) ?? rxvtArrow(final, "shift"));
  }

  private kittyKey(fields: ReadonlyArray<string>): void {
    const [code, shifted, base] = (fields[0] ?? "")
      .split(":")
      .map((part) => Number.parseInt(part, 10));
    const text = (fields[2] ?? "")
      .split(":")
      .map(Number)
      .filter((point) => point >= 32 && point <= 0x10ffff);
    this.key(
      codePointKey(code ?? 0, modifiers(fields[1]), {
        ...(shifted ? { shifted } : {}),
        ...(base ? { base } : {}),
        ...(text.length > 0 ? { text: String.fromCodePoint(...text) } : {}),
      }),
    );
  }

  private string(introducer: string): Unfinished | null {
    for (let index = this.at + 2; index < this.buffer.length; index++) {
      const code = this.buffer.charCodeAt(index);
      if (code !== 0x1b && code !== 0x07) continue;
      if (code === 0x1b && index + 1 === this.buffer.length) return "string";
      const finished = code === 0x07 || this.buffer[index + 1] === "\\";
      const body = this.buffer.slice(this.at + 2, index);
      this.at = index + (code === 0x07 ? 1 : finished ? 2 : 0);
      if (finished)
        for (const reply of stringReplies(introducer, body)) this.emit({ type: "reply", reply });
      return null;
    }
    if (this.buffer.length - this.at > MAX_STRING) this.at = this.buffer.length;
    return "string";
  }

  private pasteStep(): Unfinished | null {
    const start = this.at;
    let end = this.buffer.indexOf(PASTE_END, start);
    if (end < 0) {
      // The end mark itself may be split.
      const keep = Math.min(PASTE_END.length - 1, this.buffer.length - start);
      this.paste!.push(this.buffer.slice(start, this.buffer.length - keep));
      this.at = this.buffer.length - keep;
      return "paste";
    }
    // A pasted end mark would turn the rest into keys. If another end follows without a start, this was not the end.
    for (;;) {
      const next = this.buffer.indexOf(PASTE_END, end + 1);
      const reopened = this.buffer.indexOf(PASTE_START, end);
      if (next < 0 || (reopened >= 0 && reopened < next)) break;
      end = next;
    }
    this.at = end + PASTE_END.length;
    this.endPaste(this.buffer.slice(start, end));
    return null;
  }

  private endPaste(last: string): void {
    const text = cleanPaste(utf8([...this.paste!, last].join("")));
    this.paste = null;
    this.emit({ type: "paste", text });
  }
}
