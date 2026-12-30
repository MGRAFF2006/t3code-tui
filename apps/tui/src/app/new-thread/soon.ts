/** Enter came before the settings of the machine did: it starts once they are here, with what stood on the screen. */
import type { App } from "../types.ts";

const LONGEST_MS = 10_000;

/** What the page says it starts with. null: only the machine knows it yet. */
export interface Shown {
  readonly model: string | null;
  readonly permissions: string | null;
  readonly workspace: string;
}

export interface Soon {
  readonly wait: (start: () => void) => void;
  /** False: nothing waited. */
  readonly takeBack: () => boolean;
}

export function createSoon(
  app: App,
  page: {
    readonly environmentId: () => string | undefined;
    readonly isLoading: () => boolean;
    readonly shown: () => Shown;
    readonly isInFront: () => boolean;
    /** Tells when something of the settings came. Returns how to stop. */
    readonly follow: (run: () => void) => () => void;
  },
): Soon {
  let end: (() => void) | null = null;
  const takeBack = () => {
    const stop = end;
    end = null;
    stop?.();
    return stop !== null;
  };
  const host = () =>
    app.overview().hosts.find(({ environmentId }) => environmentId === page.environmentId());
  return {
    takeBack,
    wait: (start) => {
      takeBack();
      const name = host()?.label ?? "this machine";
      const before = page.shown();
      const isGone = () => {
        const phase = host()?.phase;
        return phase === undefined || phase === "offline" || phase === "blocked";
      };
      const giveUp = (why: string) => {
        takeBack();
        app.fail(`${why} Your text stays here.`, start);
      };
      const look = () => {
        // Whoever went on to something else is not pulled into a thread.
        if (!page.isInFront() || !app.isFree()) takeBack();
        else if (isGone()) giveUp(`${name} is not connected.`);
        else if (!page.isLoading()) {
          takeBack();
          const now = page.shown();
          const other = (
            [
              ["model", "The model is another one"],
              ["permissions", "The permissions are others"],
              ["workspace", "The workspace is another one"],
            ] as const
          ).find(([key]) => before[key] !== null && before[key] !== now[key]);
          if (other === undefined) start();
          else app.fail(`Not started. ${other[1]} now. Enter starts it so.`);
        }
      };
      if (isGone()) {
        giveUp(`${name} is not connected.`);
        return;
      }
      let done = () => {};
      const waiting = new Promise<void>((resolve) => {
        done = resolve;
      });
      const stops = [
        page.follow(look),
        app.client.overview.subscribe(look),
        app.clock.later(LONGEST_MS, () => giveUp(`The settings of ${name} did not come.`)),
        done,
      ];
      end = () => {
        for (const stop of stops) stop();
      };
      void app.busy(`Starts as soon as the settings of ${name} are here`, waiting);
    },
  };
}
