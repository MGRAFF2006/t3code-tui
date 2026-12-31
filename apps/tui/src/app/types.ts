/**
 * What pages and actions are made of. A new area brings a folder with its page and its actions and one line in
 * `areas.ts`. See README.md.
 */
import type { Capabilities, TerminalEvent } from "../term/types.ts";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Hint, Title } from "../ui/blocks/bars.ts";
import type { LineState } from "../ui/blocks/line.ts";
import type { SheetRow } from "../ui/blocks/sheet.ts";
import type { EnvironmentId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { Line, Span, Surface } from "../ui/types.ts";
import type { Overview, Project, Result, T3Client, ThreadRef, ThreadRow } from "../client/types.ts";
import type { Kept } from "./kept.ts";
import type { Settings } from "./settings.ts";
import type { TextStore } from "./half-written.ts";

/** Time from outside, so that tests decide when it passes. */
export interface Clock {
  /** Milliseconds since 1970. */
  now(): number;
  later(milliseconds: number, run: () => void): () => void;
}

/**
 * Whether an action can run now. False: it has nothing to do here and is not shown. A sentence: it is shown dim with
 * this reason, and its key says it too.
 */
export type Possible = boolean | string;

export interface Action {
  /** Such as `thread.settle`. */
  readonly id: string;
  /** The name of the desktop app. It stands in Ctrl+K and in `m`. Without one the action is only a key. */
  readonly name?: string | ((app: App) => string);
  /** More words that find it in Ctrl+K. */
  readonly terms?: ReadonlyArray<string>;
  /** What it opens takes Enter at once, so its letter waits like one that changes something, and Enter is part of a word. */
  readonly asksAtOnce?: boolean;
  /** `ctrl+k`, `s`, `shift+g`, `enter`, `?`. Letters only work while no cursor is on the screen. */
  readonly keys?: ReadonlyArray<string>;
  /**
   * Its letter only moves or shows something, or opens a line where what follows is text. Every other letter waits a
   * moment, because it may be the first one of a word.
   */
  readonly atOnce?: true;
  /** How the keys are written when `keys` is more than a person needs: `↑↓`. */
  readonly shown?: string;
  /** The places where its keys work, see `Page.places`. Everywhere if left out. */
  readonly where?: ReadonlyArray<string>;
  readonly when?: (app: App) => Possible;
  readonly run: (app: App, key?: string) => void;
  /** One or two words for the hint line. */
  readonly hint?: string | ((app: App) => string);
  /** What the keys sheet says. Left out: the action is not listed there. */
  readonly help?: string | ((app: App) => string);
  /** The key and words of the keys sheet when it speaks for a second action too: `s z`. */
  readonly helpKeys?: string;
  /** The kind of thing it acts on, see `Page.marked`. It is then listed in `m`. */
  readonly on?: string;
  /** It can be done with several ticked rows at once. */
  readonly many?: boolean;
  /** What Ctrl+K is most likely opened for while it is possible. It stands above everything then. */
  readonly first?: boolean;
  /** In `m` it stands first while this is so: something was begun, and this finishes it. */
  readonly leads?: (app: App) => boolean;
  /** Of use only with a key, and it has none by itself: the page of keys offers it, Ctrl+K only once it has one. */
  readonly needsKey?: boolean;
  /** It takes something away for good. In `m` it stands last, apart from the others. */
  readonly danger?: boolean;
}

/** One hint: an action by its id, with other words where they say more, or something of the page's own. */
export type HintEntry = string | { readonly id: string; readonly label: string } | Hint;

/**
 * What the common keys do on a page. The keys themselves are in the action table, once for all pages. What is left out
 * does not exist there.
 */
export interface Moves {
  /** `↑` `↓` `j` `k` */
  readonly step?: (by: 1 | -1) => void;
  /** `Space` `PgUp` `PgDn` */
  readonly turn?: (by: 1 | -1) => void;
  /** `g` `G` `Home` `End` */
  readonly edge?: (to: "start" | "end") => void;
  /** `n` `p`: the next thing that matters */
  readonly jump?: (by: 1 | -1) => void;
  readonly enter?: () => void;
  /** `Tab`. A page without a second place at this moment has none, so that no key is named that does nothing. */
  readonly other?: (() => void) | undefined;
  readonly copy?: () => void;
  readonly filter?: () => void;
  /** `^F` */
  readonly find?: () => void;
}

export interface Status {
  readonly left: ReadonlyArray<Span>;
  readonly right: ReadonlyArray<Span>;
  /** What a click on the left words does. */
  readonly run?: () => void;
}

/** The line of a page. Its text and cursor live in the page. */
export interface PageLine {
  readonly state: LineState;
  readonly placeholder: string;
  /** What Enter does with the text when that cannot be taken back: `sends this`, `posts this`. */
  readonly sends?: string | undefined;
  /** In place of that while the keys are elsewhere: how one gets here. */
  readonly idle?: string;
  /** The cursor is here: letters are text. */
  readonly focused: boolean;
  readonly change: (state: LineState) => void;
  /** Somebody clicked into it. */
  readonly focus: () => void;
}

/** Something that asks and stands above the line but does not take the keys by itself: an approval, suggestions. */
export interface Dock {
  readonly title: ReadonlyArray<Span>;
  readonly right?: ReadonlyArray<Span>;
  /** Rows it wants at this width, of at most `most`. */
  height(width: number, most: number): number;
  draw(surface: Surface): void;
}

export interface PageView {
  /** The keys go to this page and no sheet is open. */
  readonly active: boolean;
  /** And there is no cursor, so the bar shows where they go. */
  readonly focused: boolean;
  /** Under 20 rows: no empty rows to set things apart. */
  readonly small: boolean;
}

/** One place on the screen, from the title line to the hints. Everything is asked again for each frame. */
export interface Page {
  /** The same page opened again has the same key. */
  readonly key: string;
  title(): Title;
  /** The names for `Action.where`, most specific first, such as `conversation:read` and `conversation`. */
  places(): ReadonlyArray<string>;
  /** Hints in order of use. */
  hints(): ReadonlyArray<HintEntry>;
  /** Draws between title and status rule. Returns the rows hidden above and below. */
  body(
    surface: Surface,
    view: PageView,
  ): {
    readonly above: number;
    readonly below: number;
    /** What to say behind the number of hidden rows above. */
    readonly aboveMore?: ReadonlyArray<Span>;
  };
  /** Words for the rule above the line, for a page of this width. */
  status(width: number): Status;
  readonly moves?: Moves;
  readonly line?: () => PageLine | null;
  /** One sentence about the marked row, in place of the line. */
  readonly foot?: (width: number) => ReadonlyArray<Span>;
  readonly dock?: () => Dock | null;
  /** `full` pages always have the whole screen. `wide` pages cover the thread list below 160 columns and stand beside the page before them above that. */
  readonly place?: "main" | "wide" | "full" | "beside";
  /** The kinds of the marked thing, for `m`: `thread`, `message`. */
  readonly marked?: () => ReadonlyArray<string>;
  /** The thread the page belongs to. */
  readonly thread?: () => ThreadRef | null;
  /** The machine that lends its link to the one this page is about. */
  readonly through?: () => EnvironmentId;
  /** What `^O` can change here. */
  readonly options?: () => OptionSource | null;
  /** Where what somebody says is written. */
  readonly dictation?: () => Dictation | null;
  /** What a new thread takes over from this page. */
  readonly carries?: () => {
    readonly model: ModelSelection;
    readonly runtimeMode?: RuntimeMode;
  } | null;
  /** A project that was just added, for a page that waits for one. */
  readonly takesProject?: (project: Project) => void;
  /** What is over the count at the top right, such as `offline`. */
  readonly corner?: () => ReadonlyArray<Span> | null;
  /** Left of that count, and the first to go when room is short: the machine. */
  readonly beside?: () => ReadonlyArray<Span>;
  /** Events before anything else sees them. True: done. For suggestions and requests. */
  readonly before?: (event: TerminalEvent) => boolean;
  /** It asks which key is pressed, so Alt with a letter is not taken for Esc and that letter. */
  readonly wantsKey?: () => boolean;
  /** Everything no action and no line wanted. */
  readonly event?: (event: TerminalEvent) => boolean;
  /** Where words go that were typed while letters are commands here: which key takes them, and what the last row says of it. */
  readonly words?: () => {
    readonly key: string;
    readonly says: (quoted: string) => string;
    readonly take: (text: string) => void;
    /** A second key that `says` names. */
    readonly also?: { readonly key: string; readonly take: (text: string) => void };
  } | null;
  /** `^R`: what it goes on with here, or null. */
  readonly goOn?: () => { readonly words: string; readonly run: () => void } | null;
  /** `^C` `^C`: what the second press stops, or null when nothing runs. */
  readonly stop?: () => {
    /** `Stop this turn`. The first press says it, Ctrl+K lists it. */
    readonly name: string;
    /** Why this person cannot stop it. */
    readonly blocked?: string;
    readonly run: () => void;
    readonly still: () => boolean;
  } | null;
  /**
   * The page is the screen of another program. It gets everything between title and hints while it has no line. While
   * somebody types in it every event goes to it first; what `send` does not take goes on to the table.
   */
  readonly shell?: {
    readonly typing: () => boolean;
    readonly send: (event: TerminalEvent) => boolean;
  };
  /** `Esc`. False: there is nothing to step back from inside the page. */
  readonly back?: () => boolean;
  /** Stays open beside or behind the list when the keys go back there. */
  readonly stays?: boolean;
  /** Something runs, so the status rule counts seconds. */
  readonly ticking?: () => boolean;
  /** After the frame that showed it. */
  readonly drawn?: () => void;
  /** It is opened once more while it is in front, from the list or by name. */
  readonly opened?: () => void;
  /** It is on screen, or no longer. */
  readonly shown?: () => void;
  readonly hidden?: () => void;
  readonly close?: () => void;
}

export interface OptionGroup {
  readonly name: string;
  /** More words for all of its choices. */
  readonly terms?: string;
  readonly values: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly on: boolean;
    /** More words that find it. */
    readonly terms?: string;
    readonly note?: string | undefined;
    readonly disabled?: string | null;
    readonly set: () => void;
  }>;
}
export interface OptionSource {
  readonly title: string;
  readonly placeholder: string;
  /** What the choices are for: `This model`. */
  readonly subject?: string;
  readonly groups: () => ReadonlyArray<OptionGroup>;
}

/** The message that is written on a page, for words that come from somewhere else than the keyboard. */
export interface Dictation {
  readonly environmentId: EnvironmentId;
  readonly projectId: Project["id"] | null;
  /** At the cursor, also when the page was left meanwhile. */
  readonly put: (text: string) => void;
}

interface SheetBase {
  readonly title: string | ReadonlyArray<Span>;
  readonly hints?: ReadonlyArray<Hint>;
  readonly closed?: () => void;
}

/** Rows with a key in front, for up to nine fixed answers. No cursor. */
export interface ChooseSheet extends SheetBase {
  readonly kind: "choose";
  /** What the keys do, `choose` if left out. */
  readonly verb?: string;
  /** Said above the answers. A function is asked for each frame, for what only comes while the question is open. */
  readonly text?: string | (() => string);
  /** Stand in place of the usual ones, where Esc does more than go back. */
  readonly instead?: ReadonlyArray<Hint>;
  /** The key of the answer Enter gives before anybody moved the bar. */
  readonly enter?: string;
  /** Its title is drawn like the marked row over the whole width, for what must not be overlooked without colours. */
  readonly loud?: boolean;
  /** Without the empty row below it, for a question that should hide as little as possible. */
  readonly low?: boolean;
  /** The answer with `n` changes nothing. It is shown first, wherever it stands here. */
  readonly answers: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly note?: string;
    readonly run: () => void;
  }>;
}

export interface PickRow extends SheetRow {
  readonly run: () => void;
  /** What Enter does here when it is not what it does on the other rows. */
  readonly enter?: string;
  /** Stays open after Enter, for switches. */
  readonly keep?: boolean;
  /** A row of a form for words: what is typed or pasted on it opens its line and goes in there. */
  readonly writes?: boolean;
}

/** A line with a cursor; what is typed filters the rows. */
export interface PickSheet extends SheetBase {
  readonly kind: "pick";
  readonly placeholder: string;
  readonly text?: string;
  /** The key of the row that is marked first: what is set now. Otherwise the first one is. */
  readonly start?: string | undefined;
  /** Called for each frame. The page keeps what is expensive. */
  readonly rows: (query: string) => ReadonlyArray<PickRow>;
  /** For lists without an end: a third of the screen, so that the page behind stays readable. */
  readonly long?: boolean;
  /** The best row comes first, maybe a moment later than the others. The mark stays on the first one until it is moved. */
  readonly best?: boolean;
  /** Another row was marked. */
  readonly marked?: (key: string) => void;
  /** The rows for this text are still on their way, so Enter waits for them. */
  readonly waits?: (query: string) => boolean;
  /** Such as why nothing matches. */
  readonly emptyFor?: (query: string) => string | null;
  /** How many there are without a filter. */
  readonly total?: () => number;
  readonly empty?: string;
  readonly right?: Hint | undefined;
  /** It is Ctrl+K itself, so that key leads nowhere else. */
  readonly isPalette?: boolean;
  readonly enter?: string;
  /** Tab takes the row as Enter does, and the sheet stays with an empty line, for several choices in one go. */
  readonly several?: boolean;
}

/** Only the line, with a label that says what the text will do. */
export interface AskSheet extends SheetBase {
  readonly kind: "ask";
  readonly placeholder: string;
  readonly text?: string;
  readonly enter: string;
  /** Ctrl+J begins a new line. */
  readonly multiline?: boolean;
  /** Not to be seen while it is typed. */
  readonly secret?: boolean;
  /**
   * Where the text lives while it is written. Whoever gives it empties it too. Left out, it is kept under the title and
   * the thread or page it is about until it was used, and stands here again the next time.
   */
  readonly draft?: TextStore;
  /** It may be a key or a link that works once, so nothing of it is kept. */
  readonly fleeting?: boolean;
  /** Said above the line. */
  readonly about?: string;
  /**
   * Returns a sentence when the text cannot be used. The line then stays, with the text and the sentence. What somebody
   * else has to take, such as a machine, is a promise of `App.enter`: the line waits for the answer.
   */
  readonly run: (text: string) => string | null | Promise<string | null>;
}

/** Rows of name and value. The rows open other sheets or act. */
export interface FormSheet extends SheetBase {
  readonly kind: "form";
  /** The key of the row where most people go on. It holds until somebody moves the bar. Otherwise the first one is marked. */
  readonly start?: () => string;
  readonly rows: () => ReadonlyArray<PickRow>;
}

/** Something to read. The arrows scroll it, Esc closes it. */
export interface TextSheet extends SheetBase {
  readonly kind: "text";
  readonly lines: (width: number) => ReadonlyArray<Line>;
  readonly status: string;
  /** What a letter does here, such as copying it all. */
  readonly keys?: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly run: () => void;
  }>;
  /** Stands where the line is. */
  readonly foot: (width: number) => string;
}

export type Sheet = ChooseSheet | PickSheet | AskSheet | FormSheet | TextSheet;

export interface OpenOptions {
  /** On top of the page that is open, as for a subagent. `Esc` returns to it. */
  readonly over?: boolean;
  /** Belongs to the thread that is open, such as a subagent: over it, or beside it where the person wants that. */
  readonly aside?: boolean;
  /** Something to look for there, from a search. */
  readonly find?: { readonly text: string; readonly messageId: MessageId | null };
}

/** The running program as pages and actions see it. */
export interface App {
  readonly client: T3Client;
  readonly clock: Clock;
  readonly settings: () => Settings;
  readonly change: (settings: Partial<Settings>) => void;
  /** Shows how the program looks with these, and keeps nothing. null: as the settings say again. */
  readonly tryOn: (look: Partial<Settings> | null) => void;
  /** Texts that outlive the program: what was written and not sent, saved views. */
  readonly kept: Kept;
  readonly overview: () => Overview;
  /** What the screen can show, after theme and wishes. The same object until it changes. */
  readonly capabilities: () => Capabilities;
  /** The page the keys go to, sheets aside. */
  readonly page: () => Page;
  /** The page in sight beside the list while the keys are in the list. */
  readonly beside: () => Page | null;
  /** The thread that thread actions are about: marked in the list, or open. */
  readonly target: () => ThreadRow | null;
  readonly rowOf: (ref: ThreadRef) => ThreadRow | null;
  /** The bar of the thread list stands there as soon as the thread is in it. */
  readonly markInList: (ref: ThreadRef) => void;
  /** The key of the thread that is open, also while the keys are in the list. */
  readonly openKey: () => string | null;
  /** The threads as they stand in the list now, sorted and filtered. */
  readonly listed: () => ReadonlyArray<ThreadRow>;

  readonly openThread: (ref: ThreadRef, options?: OpenOptions) => void;
  readonly push: (page: Page) => void;
  /**
   * Shows a page beside the one that is open and leaves the keys there. Nothing happens without room for both, or when
   * something else stands there already.
   */
  readonly pushBeside: (key: string, make: () => Page) => void;
  /** Gives the keys to the page of this key if it stands beside. */
  readonly toBeside: (key: string) => boolean;
  /** One place back: out of the page, or to the list. */
  readonly back: () => void;
  readonly toList: () => void;
  readonly focusPage: () => void;
  /** Closes a page wherever it is in the stack. */
  readonly leave: (page: Page) => void;

  readonly open: (sheet: Sheet) => void;
  /** Only this one, wherever it stands by then. */
  readonly closeSheet: (sheet: Sheet) => void;
  readonly closeSheets: () => void;
  /**
   * To be asked before something is waited for. What it returns says afterwards whether the person is still there: the
   * same page, sheet and thread, and nothing written. Only then may an answer open or close something or move the bar.
   * `missed` is said when they are not.
   */
  readonly here: () => (missed?: string) => boolean;
  /**
   * After waiting, `open`, `push`, `openThread`, `toList` and `closeSheets` do nothing by themselves for somebody who went
   * on: what came late is offered behind `^R`. This is for what has looked itself, or has to be asked in any case.
   */
  readonly anyway: (run: () => void) => void;
  /** No sheet is open. */
  readonly isFree: () => boolean;
  /** Each time the last sheet is gone. Returns how to stop. */
  readonly whenFree: (run: () => void) => () => void;

  /** Since when nobody pressed a key and nothing was said, asked or on its way, in milliseconds. */
  readonly calmFor: () => number;
  /** Since the last key, click or paste. */
  readonly idleFor: () => number;

  /** A result, in place of the hints for 4 seconds. With `stays` until the next key, and in full. */
  readonly say: (text: string, stays?: boolean) => void;
  /** Takes this sentence away if it still stands there, because it is not true any more. */
  readonly unsay: (text: string) => void;
  /** Why an action cannot run now. The sentence goes when that is no longer so. */
  readonly refuse: (action: Action, why: string) => void;
  /** Said once nothing else stands there and nobody is in the middle of something. */
  readonly whenQuiet: (text: string) => void;
  /** Stands in the title of the window before everything else, for what must be seen from elsewhere. null: over. */
  readonly mark: (words: string | null) => void;
  /** A failure stays until a key is pressed. `retry` is what Ctrl+R does. */
  readonly fail: (text: string, retry?: () => void, does?: string) => void;
  /** Work that takes time. Words that change are asked again each second. Shown in the status rule until it is done. */
  readonly busy: <A>(words: string | (() => string), work: Promise<A>) => Promise<A>;
  /** The words of `busy` while something takes time. */
  readonly working: () => string | null;
  /** Waits for a result and says what failed. */
  readonly act: (
    work: () => Promise<Result>,
    done?: {
      readonly say?: string;
      readonly undo?: () => Promise<Result>;
      /** The thread it is about, by its key. An undo marks its row again. */
      readonly about?: string;
      /** What an undo takes back, in a word: `Settle`. */
      readonly undoes?: string;
      /** What is said after an undo that does not bring back everything. */
      readonly undone?: string;
      /** What the status rule says when the answer takes its time. */
      readonly busy?: string;
      /** From a form that stays open: its last row tries again, with what was put right. */
      readonly inForm?: boolean;
    },
  ) => Promise<boolean>;
  /** `act` for the line of a sheet: comes back with why it was refused, for the line to say, or with null. */
  readonly enter: (
    work: () => Promise<Result>,
    done?: Parameters<App["act"]>[1],
  ) => Promise<string | null>;
  /** `amount`, such as `12 lines`, is said with it. */
  readonly copy: (text: string, what: string, amount?: string) => void;
  /** Gives the screen to another program, such as `$EDITOR`, and draws everything again once it is back. */
  readonly suspend: <A>(run: () => Promise<A>) => Promise<A>;
  readonly redraw: (reason?: "input" | "data") => void;
  readonly quit: () => void;

  /** The table, for sheets that are made from it. */
  readonly table: ActionTable;
  readonly history: ThreadHistory;
  /** Through the threads and pages that were open, as in a browser. */
  readonly trail: {
    readonly possible: (by: 1 | -1) => boolean;
    readonly go: (by: 1 | -1) => void;
  };
  /** What Ctrl+Z takes back. */
  readonly undo: {
    readonly possible: () => boolean;
    readonly run: () => void;
    /**
     * `about` is the thread whose row is marked again afterwards. Without one the step belongs to the page that is open,
     * and is only taken back there. What is said next names it.
     */
    /** `undone`: what is said afterwards, where not everything is as it was. */
    readonly push: (step: () => Promise<Result>, about?: string, undone?: string) => void;
  };
  /** Two presses of a key, Ctrl+C if none is named: the first says what the second will do. */
  readonly arm: (words: string, run: () => void, still: () => boolean, key?: string) => void;
  /** The failure on the screen can be tried again. */
  readonly retry: () => (() => void) | null;
}

export interface ActionTable {
  readonly all: ReadonlyArray<Action>;
  /** Commands that come and go with the place. They have no keys. */
  readonly more: () => ReadonlyArray<Action>;
  readonly find: (id: string) => Action | undefined;
  readonly nameOf: (action: Action) => string;
  readonly keyOf: (action: Action) => string;
  /** All of its keys, after the settings. */
  readonly keysOf: (action: Action) => ReadonlyArray<string>;
  readonly possible: (action: Action) => Possible;
  readonly run: (id: string) => void;
}

/** The threads opened here, newest first. */
export interface ThreadHistory {
  readonly keys: () => ReadonlyArray<string>;
}

export interface Area {
  readonly actions: ReadonlyArray<Action>;
  /** Commands for Ctrl+K that only exist here and now, such as those of the project. */
  readonly more?: (app: App) => ReadonlyArray<Action>;
}
