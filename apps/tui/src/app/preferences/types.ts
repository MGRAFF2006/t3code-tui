/**
 * What the settings page is made of. A source lists the scopes it knows, such as this terminal, a machine or a project,
 * and each scope its settings. The page, Ctrl+K and the way back to a default come from that.
 */
import type { Title } from "../../ui/blocks/bars.ts";
import type { App } from "../types.ts";

/** What is kept elsewhere takes a moment: true once it is there, or what Ctrl+Z does then. Failures were said by then. */
export type Done = void | Promise<boolean | string>;

/** The line stays open with the text and says this. */
export interface Refused {
  readonly refused: string;
}

export interface Choice {
  readonly label: string;
  readonly note?: string;
  readonly on: boolean;
  /** It is saved like this already, so choosing it changes nothing. */
  readonly same?: boolean;
  readonly set: () => Done;
}

/** What Enter does. */
export type Change =
  /** Two values: Enter takes the other one. */
  | { readonly kind: "flip"; readonly to: string; readonly set: () => Done }
  | { readonly kind: "choose"; readonly choices: () => ReadonlyArray<Choice> }
  | {
      readonly kind: "text";
      readonly text: string;
      readonly placeholder: string;
      /** Prose over several lines. */
      readonly lines?: boolean;
      /** Returns a sentence when the text cannot be used. Where it is kept elsewhere, that comes as `refused`. */
      readonly set: (text: string) => string | null | Promise<boolean | string | Refused>;
    }
  /** A list of its own, one Enter deeper. */
  | {
      readonly kind: "open";
      /** It opens nothing and asks nothing, but changes something. */
      readonly atOnce?: true;
      readonly run: () => void;
    };

export interface Setting {
  /** Unique in its scope. */
  readonly id: string;
  readonly group: string;
  /** The name of the desktop app where it has one. */
  readonly name: string;
  /** More words that find it. */
  readonly terms?: ReadonlyArray<string>;
  /** Never a secret, only dots for one. */
  readonly value: string;
  /** One sentence for the foot. */
  readonly about: string;
  /** Not the default, or not what a wider scope says. */
  readonly changed: boolean;
  /** What `x` brings back, in words: `off`, or `on, from homelab-dev`. */
  readonly usual: string;
  readonly change: Change;
  readonly reset: () => Done;
  /** Said after a change: what Ctrl+Z does then. Left out where it does nothing. */
  readonly back?: string;
  /** Why it does nothing here now. It can still be changed. */
  readonly idle?: string | null;
  /** Its group stands behind one line until somebody opens it. */
  readonly folded?: boolean;
  /** It is no value but something to do, and stands apart from the others. */
  readonly acts?: boolean;
  /** What Enter does, where that is not "change". */
  readonly enter?: string;
  /** What `x` does where nothing usual is behind it, such as `take away`. It is no change then, and not counted as one. */
  readonly away?: string;
  /** Of several that could count, this one does. */
  readonly used?: boolean;
  /** Nothing is set here. */
  readonly dim?: boolean;
  /** Tries what is set, such as an address. */
  readonly test?: () => void;
  /** Why it cannot be changed. */
  readonly locked?: string | null;
}

export interface Scope {
  /** `terminal`, `machine:…`, `project:…` */
  readonly key: string;
  readonly name: string;
  readonly note?: string;
  /** The title of its page, if that is not simply "Settings". */
  readonly title?: () => Title;
  /** False: Ctrl+K does not list each of its settings. */
  readonly named?: boolean;
  readonly settings: () => ReadonlyArray<Setting>;
  /** In place of how many settings there are. */
  readonly counted?: () => string;
  /** In place of the rows while they are not there. */
  readonly problem?: () => string | null;
  /** Tells when a value changed somewhere else. */
  readonly subscribe?: (listener: () => void) => () => void;
}

/** What a settings page is about, when it is not this terminal, a machine or a project. */
export interface Owner {
  readonly key: string;
  readonly scopes: () => ReadonlyArray<Scope>;
  /** The hint of the key that goes to another one. */
  readonly other: string;
  /** For the choice of another one. */
  readonly title: string;
  readonly placeholder: string;
  /** While there is none. */
  readonly gone: string;
}

export type Source = (app: App) => ReadonlyArray<Scope>;
