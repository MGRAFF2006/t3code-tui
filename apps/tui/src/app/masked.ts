/** Addresses that are a key: whoever reads one can use it. On the screen they stand without that part. */
import type { App } from "./types.ts";

const DOTS = "••••";
const MOMENT_MS = 5_000;

/** The way to it stays readable, so that one sees which machine it leads to. */
export const masked = (address: string): string =>
  address
    .replace(/(\/hooks\/).+$/u, `$1${DOTS}`)
    .replace(/([?&#](?:token|code|key)=)[^&#]+/giu, `$1${DOTS}`)
    .replace(/#(?!(?:token|code|key)=).+$/iu, `#${DOTS}`);

export interface Peek {
  /** As it may stand on the screen now. */
  readonly of: (address: string) => string;
  /** Shows all of it for some seconds. */
  readonly show: () => void;
}

export function createPeek(app: App): Peek {
  let until = 0;
  return {
    of: (address) => (app.clock.now() < until ? address : masked(address)),
    show: () => {
      until = app.clock.now() + MOMENT_MS;
      app.clock.later(MOMENT_MS, () => app.redraw());
      app.redraw();
    },
  };
}

export const copyKey = (app: App, address: string) =>
  app.copy(address, "The whole address, with its key,");
