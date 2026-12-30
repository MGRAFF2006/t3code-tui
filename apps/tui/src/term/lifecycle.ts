// oxlint-disable effecttsgo/global-timers -- no Effect in this layer
import { printable } from "./printable.ts";

const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGTERM: 15 } as const;

let outlived: ((error: unknown) => void) | null = null;
/** From now on a promise that fails without anybody listening is told to `tell`, and the program goes on. */
export const outliveRejections = (tell: (error: unknown) => void): void => {
  outlived = tell;
};
export const outlivesRejections = () => outlived !== null;

/**
 * Puts the terminal back however the program ends. Only a kill that cannot be caught gets past this.
 * Returns a function that takes the handlers away again.
 */
export function guard(terminal: {
  readonly restore: () => void;
  readonly stopped: () => void;
  readonly continued: () => void;
  readonly resized: () => void;
}): () => void {
  const removals: Array<() => void> = [];
  const on = (event: string, listener: (...args: ReadonlyArray<unknown>) => void) => {
    process.on(event, listener);
    removals.push(() => process.off(event, listener));
  };
  const crash = (error: unknown) => {
    terminal.restore();
    // oxlint-disable-next-line effecttsgo/global-console -- the last words, on the normal screen
    console.error(
      printable(
        error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error),
      ),
    );
    process.exit(1);
  };
  on("exit", terminal.restore);
  on("uncaughtException", crash);
  on("unhandledRejection", (error) => (outlived === null ? crash(error) : outlived(error)));
  for (const [signal, number] of Object.entries(SIGNALS))
    on(signal, () => {
      terminal.restore();
      process.exit(128 + number);
    });
  // Ctrl+Z is a key here. This is somebody else stopping us, such as `kill -TSTP`.
  let awake: ReturnType<typeof setInterval> | undefined;
  on("SIGTSTP", () => {
    terminal.stopped();
    // Nothing reads the terminal now, and Node ends when nothing is left to wait for.
    clearInterval(awake);
    awake = setInterval(() => {}, 60_000);
    process.kill(process.pid, "SIGSTOP");
  });
  on("SIGCONT", () => {
    clearInterval(awake);
    terminal.continued();
  });
  on("SIGWINCH", terminal.resized);
  return () => {
    for (const remove of removals) remove();
  };
}
