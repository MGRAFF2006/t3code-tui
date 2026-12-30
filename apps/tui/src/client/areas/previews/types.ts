/** The browser tabs of a thread, which an agent can use, and the dev servers on its machine. */
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

export interface PreviewTab {
  readonly id: string;
  /** The address while the page has no title. */
  readonly title: string;
  readonly url: string | null;
  readonly state: "loading" | "open" | "failed";
  readonly problem: string | null;
  /** An agent opened it for itself and goes on working in it. Not known of tabs that the desktop app runs. */
  readonly agentUses: boolean;
  /** This client has control. The agent waits until it is given back. */
  readonly held: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  /** 1 is 100 %. */
  readonly zoom: number;
  readonly appearance: Appearance;
  /** `iPhone SE, 375 × 667`. null: as large as whoever watches it. */
  readonly size: string | null;
  /** The browser profile its cookies are in. Fixed when it was opened. */
  readonly profile: string;
}

export type Appearance = "system" | "light" | "dark";
export type Where =
  | { readonly url: string }
  | "back"
  | "forward"
  | "reload"
  | "reload without cache";

/** A device a page can be shown as. */
export interface PageSize {
  readonly id: string;
  /** "iPhone SE" */
  readonly name: string;
  readonly kind: string;
  readonly width: number;
  readonly height: number;
}
export type PageSizeChoice =
  | "fill"
  | { readonly width: number; readonly height: number }
  | { readonly device: string; readonly turned: boolean };

/** Profiles T3 always has. Nothing of the second one is kept. */
export const USUAL_PROFILE = "default";
export const PRIVATE_PROFILE = "incognito";
/** The steps of its zoom. */
export const ZOOMS: ReadonlyArray<number> = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5,
];

/** T3 only knows servers that an agent or one of its terminals started. */
export interface DevServer {
  readonly port: number;
  /** "vite", as far as the machine knows. */
  readonly name: string | null;
  /** As the machine itself reaches it. From another computer it needs `forwards`. */
  readonly url: string;
  /** This thread started it. Those come first. */
  readonly mine: boolean;
  readonly canStop: boolean;
}

export interface PreviewsState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly tabs: ReadonlyArray<PreviewTab>;
  readonly servers: ReadonlyArray<DevServer>;
  readonly sizes: ReadonlyArray<PageSize>;
}

export interface Previews extends Signal<PreviewsState> {
  /** Opens a tab in T3's browser on that machine. It is seen in T3 in the browser, not here. */
  readonly open: (url: string, profile?: string) => Promise<Result>;
  /** Takes control for it and gives it back. An agent that has the tab is interrupted: ask before. */
  readonly go: (id: string, where: Where) => Promise<Result>;
  readonly zoom: (id: string, factor: number) => Promise<Result>;
  readonly appearance: (id: string, appearance: Appearance) => Promise<Result>;
  readonly resize: (id: string, size: PageSizeChoice) => Promise<Result>;
  /** Cookies are those of the whole profile: ask before. */
  readonly clear: (id: string, what: "cookies" | "cache") => Promise<Result>;
  /** Everything a profile has on that machine. Its tabs are closed: ask before. */
  readonly clearProfile: (profile: string) => Promise<Result>;
  /** What the page shows, as a JPEG. */
  readonly picture: (
    id: string,
  ) => Promise<{ readonly ok: true; readonly bytes: Uint8Array } | Failure>;
  /** Keeps control until it is given back, or this program ends. */
  readonly hold: (id: string, held: boolean) => Promise<Result>;
  readonly closeTab: (id: string) => Promise<Result>;
  readonly stopServer: (port: number) => Promise<Result>;
  /** Stops watching. The tabs stay. */
  readonly close: () => void;
}

export interface PreviewArea {
  readonly previews: (ref: ThreadRef) => Previews;
}
