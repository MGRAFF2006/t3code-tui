/** The terminal as the rest of the program sees it. No escape code leaves this folder. */

export type KeyName =
  | "enter"
  | "escape"
  | "tab"
  | "backspace"
  | "delete"
  | "insert"
  | "up"
  | "down"
  | "left"
  | "right"
  | "home"
  | "end"
  | "pageup"
  | "pagedown"
  | "space"
  | `f${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;

export interface KeyEvent {
  readonly type: "key";
  /** A named key, or the lower-case character without modifiers. */
  readonly key: KeyName | (string & {});
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  /** What the key types, if anything. Includes input-method results of several characters. */
  readonly text: string | null;
}

export interface MouseEvent {
  readonly type: "mouse";
  readonly action: "press" | "release" | "drag" | "move" | "wheel-up" | "wheel-down";
  readonly button: "left" | "middle" | "right" | null;
  readonly x: number;
  readonly y: number;
  readonly shift: boolean;
  readonly ctrl: boolean;
  /** 1 for a click, 2 for a double click, 3 for a triple click. */
  readonly clicks: number;
}

export type TerminalEvent =
  | KeyEvent
  | MouseEvent
  | { readonly type: "paste"; readonly text: string }
  | { readonly type: "focus"; readonly focused: boolean }
  | { readonly type: "resize"; readonly columns: number; readonly rows: number }
  /** Capabilities, palette or light and dark became known or changed: draw everything again. */
  | { readonly type: "changed" };

export type Rgb = readonly [red: number, green: number, blue: number];

/** Answers from the terminal itself, never guessed from its name alone. Starts careful, improves as answers arrive. */
export interface Capabilities {
  readonly colors: "none" | "16" | "256" | "true";
  readonly unicode: boolean;
  readonly dark: boolean;
  readonly foreground: Rgb | null;
  readonly background: Rgb | null;
  readonly palette: ReadonlyArray<Rgb> | null;
  /** Shift+Enter, Ctrl+Enter and Esc arrive unmistakably. */
  readonly fullKeyboard: boolean;
  readonly synchronizedOutput: boolean;
  readonly styledUnderline: boolean;
  readonly links: boolean;
  readonly clipboardWrite: "yes" | "no" | "unknown";
  readonly notifications: boolean;
  readonly progress: boolean;
  readonly images: "kitty" | "iterm2" | "sixel" | null;
  readonly cellPixels: { readonly width: number; readonly height: number } | null;
  /** How wide the terminal itself draws emoji sequences. */
  readonly graphemeWidths: boolean;
  readonly pointerShapes: boolean;
  readonly multiplexer: "tmux" | "screen" | null;
}

/** One cell run ready for output. Colours are already resolved. */
export interface CellStyle {
  readonly fg: Rgb | number | null;
  readonly bg: Rgb | number | null;
  readonly bold: boolean;
  readonly dim: boolean;
  readonly italic: boolean;
  readonly reverse: boolean;
  readonly strike: boolean;
  readonly underline: "none" | "single" | "curly" | "dotted";
  readonly link: string | null;
}

export interface Terminal {
  readonly columns: number;
  readonly rows: number;
  readonly capabilities: Capabilities;
  onEvent(listener: (event: TerminalEvent) => void): () => void;
  /** Writes one frame made by the renderer. Returns false while the terminal has not taken the last one: skip, then draw the newest state. */
  writeFrame(bytes: string): boolean;
  onDrain(listener: () => void): () => void;
  setTitle(title: string): void;
  /** OSC 52, or the system tool when that is local and certain. Resolves to how it was copied. */
  copy(text: string): Promise<"terminal" | "system" | "failed">;
  notify(title: string, body: string): void;
  bell(): void;
  progress(state: "none" | "busy" | "error" | number): void;
  /** Gives the screen to another program, such as $EDITOR, and takes it back. */
  suspend<A>(run: () => Promise<A>): Promise<A>;
  /** Always leaves the terminal as it was found. Also runs on crash and signals. Safe to call twice. */
  restore(): void;
}
