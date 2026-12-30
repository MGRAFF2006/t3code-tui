/** The browser tabs of a thread, which an agent can use, and the dev servers on its machine. */
import type { Result, Signal, ThreadRef } from "../../types.ts";

export interface PreviewTab {
  readonly id: string;
  /** The address while the page has no title. */
  readonly title: string;
  readonly url: string | null;
  readonly state: "loading" | "open" | "failed";
  readonly problem: string | null;
  /** An agent opened it for itself and goes on working in it. Not known of tabs that the desktop app runs. */
  readonly agentUses: boolean;
}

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
}

export interface Previews extends Signal<PreviewsState> {
  /** Opens a tab in T3's browser on that machine. It is seen in T3 in the browser, not here. */
  readonly open: (url: string) => Promise<Result>;
  readonly closeTab: (id: string) => Promise<Result>;
  readonly stopServer: (port: number) => Promise<Result>;
  /** Stops watching. The tabs stay. */
  readonly close: () => void;
}

export interface PreviewArea {
  readonly previews: (ref: ThreadRef) => Previews;
}
