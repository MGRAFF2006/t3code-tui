/** Enter came before the settings of the machine did: it starts once they are here, with what stood on the screen. */
import type { App } from "../types.ts";

const LONGEST_MS = 10_000;

/** What the page says it starts with. null: only the machine knows it yet. */
export interface Shown {
  /** null: none was known, or it is the one of the folder somebody stands in. */
  readonly project: string | null;
  readonly model: string | null;
  readonly permissions: string | null;
  readonly workspace: string;
}

export interface Soon {
  readonly wait: (start: () => void) => void;
  /** False: nothing waited. */
  readonly takeBack: () => boolean;
  /** Something came that it may have waited for. */
  readonly look: () => void;
}

export function createSoon(
  app: App,
  page: {
    readonly environmentId: () => string | undefined;
    /** No project is known, and one can still turn up. */
    readonly isFinding: () => boolean;
    readonly isLoading: () => boolean;
    readonly shown: () => Shown;
    readonly isInFront: () => boolean;
  },
): Soon {
  let end: (() => void) | null = null;
  let look = () => {};
  const takeBack = () => {
    const stop = end;
    end = null;
    look = () => {};
    stop?.();
    return stop !== null;
  };
  const host = () =>
    app.overview().hosts.find(({ environmentId }) => environmentId === page.environmentId());
  return {
    takeBack,
    look: () => look(),
    wait: (start) => {
      takeBack();
      const name = host()?.label ?? "this computer";
      const before = page.shown();
      const isGone = () => {
        if (page.environmentId() === undefined) return false;
        const phase = host()?.phase;
        return phase === undefined || phase === "offline" || phase === "blocked";
      };
      const giveUp = (why: string) => {
        takeBack();
        app.fail(`${why} Your text stays here.`, start);
      };
      look = () => {
        // Whoever went on to something else is not pulled into a thread.
        if (!page.isInFront() || !app.isFree()) takeBack();
        else if (page.isFinding()) return;
        else if (isGone()) giveUp(`${host()?.label ?? name} is not connected.`);
        else if (!page.isLoading()) {
          takeBack();
          const now = page.shown();
          if (before.project === null && now.project !== null) {
            app.fail(`Not started yet. Enter starts it in ${now.project}.`);
            return;
          }
          const other = (
            [
              ["model", "The model is another one"],
              ["permissions", "The permissions are others"],
              ["workspace", "The workspace is another one"],
            ] as const
          ).find(([key]) => before[key] !== null && before[key] !== now[key]);
          if (other === undefined) start();
          else
            app.fail(`Not started. ${other[1]} now. Enter starts it so.`);
        }
      };
      if (!page.isFinding() && isGone()) {
        giveUp(`${name} is not connected.`);
        return;
      }
      let done = () => {};
      const waiting = new Promise<void>((resolve) => {
        done = resolve;
      });
      const stops = [
        app.client.overview.subscribe(() => look()),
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
