/** The question before something that cannot be taken back. */
import type { App } from "./types.ts";

/** For what says itself what came of it. */
export const SILENT: Promise<false> = Promise.resolve(false);

export const confirmed = (
  app: App,
  title: string,
  text: string,
  yes: string,
  run: () => void,
): void =>
  app.open({
    kind: "choose",
    title,
    text,
    answers: [
      { key: "y", label: yes, run },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
