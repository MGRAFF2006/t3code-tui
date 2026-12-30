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
  /** Somebody clicked the notification with this `id`. */
  | { readonly type: "notification"; readonly id: string }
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
  /** Shift+Enter and Ctrl+Enter arrive as such. */
  readonly fullKeyboard: boolean;
  readonly synchronizedOutput: boolean;
  readonly styledUnderline: boolean;
  readonly links: boolean;
  readonly clipboardWrite: "yes" | "no" | "unknown";
  /** Who shows them: the terminal, also over SSH, or the desktop of this machine. macOS never says what was clicked. */
  readonly notifications: "terminal" | "desktop" | "macos" | null;
  /** Says when it comes to the front and when it leaves. tmux only does with `focus-events on`. */
  readonly focusEvents: boolean;
  readonly progress: boolean;
  readonly images: "kitty" | "iterm2" | "sixel" | null;
  readonly cellPixels: { readonly width: number; readonly height: number } | null;
  /**
   * Measured: an emoji sequence such as a family takes two cells. If false, do not send it whole. Without tmux it would
   * take two cells for each part, and inside tmux the terminal outside disagrees with tmux and damages the row.
   */
  readonly graphemeWidths: boolean;
  /** Measured: U+FE0F makes a narrow symbol such as a heart two cells wide. If false, leave U+FE0F out. */
  readonly variationWidths: boolean;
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

/** The escape codes a renderer needs inside a frame. Everything takes effect at the cursor of the terminal. */
export interface FrameEncoder {
  moveTo(x: number, y: number): string;
  /** Clears the text of the whole screen in the plain style and moves to the top left. Images stay. */
  clear(): string;
  /** Clears from the cursor to the end of the row, in the style that is set. */
  clearLine(): string;
  /** From one style to the next, links included. `null` is plain. A frame starts plain and must end plain. */
  style(next: CellStyle | null, previous: CellStyle | null): string;
  /** Kitty images. Use them only if `capabilities.images` is `kitty`. */
  readonly image: {
    /** Gives the terminal a PNG under a number of our choice, without showing it. Again after `suspend`. */
    transmit(id: number, png: Uint8Array): string;
    /** Shows it in a rectangle of cells. A second place moves it. The cursor stays at the top left corner. */
    place(
      id: number,
      rect: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      },
    ): string;
    /** Takes it off the screen but keeps the data. */
    hide(id: number): string;
    /** Frees it. */
    remove(id: number): string;
  };
}

export interface Cursor {
  readonly x: number;
  readonly y: number;
  /**
   * A steady bar if left out: a block would cover the first letter of a placeholder. A page that is the screen of
   * another program passes on what that program asked for, and `own` while it asked for nothing: the terminal's own
   * shape. That comes back by itself on leaving, for `suspend` and after a crash.
   */
  readonly shape?: "block" | "bar" | "underline" | "own";
}

export interface Terminal {
  readonly columns: number;
  readonly rows: number;
  readonly capabilities: Capabilities;
  onEvent(listener: (event: TerminalEvent) => void): () => void;
  readonly encode: FrameEncoder;
  /**
   * Writes one frame made by the renderer and puts the cursor. Returns false while the terminal has not taken the last
   * one: skip, then draw the newest state on drain. The screen is cleared before the first frame.
   */
  writeFrame(bytes: string, cursor: Cursor | null): boolean;
  onDrain(listener: () => void): () => void;
  setTitle(title: string): void;
  /** OSC 52, or the system tool when that is local and certain. Resolves to how it was copied. */
  copy(text: string): Promise<"terminal" | "system" | "failed">;
  /**
   * Nothing happens where neither terminal nor desktop has notifications. A newer one with the same `id` takes the
   * place of the older. Kitty, foot and the desktop say when somebody clicks it; other terminals only come to the front.
   */
  notify(title: string, body: string, id: string): void;
  /** Takes back what was notified, where that is possible. */
  clearNotifications(): void;
  bell(): void;
  progress(state: "none" | "busy" | "error" | number): void;
  /** Gives the screen to another program, such as $EDITOR, and takes it back. `changed` follows: draw everything again. */
  suspend<A>(run: () => Promise<A>): Promise<A>;
  /** Always leaves the terminal as it was found. Also runs on crash and signals. Safe to call twice. */
  restore(): void;
}
