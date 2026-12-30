import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { App } from "../types.ts";
import { voiceOf } from "./kept.ts";

const PATIENCE_MS = 15_000;

/** `run` once the machine has said what it can do with speech, and that this client may use it. */
export async function whenKnown(
  app: App,
  environmentId: EnvironmentId,
  run: () => void,
): Promise<void> {
  const voice = voiceOf(app, environmentId);
  if (voice.get().loading) {
    const arrived = new Promise<void>((resolve) => {
      const end = () => {
        stop();
        late();
        resolve();
      };
      const stop = voice.subscribe(() => !voice.get().loading && end());
      const late = app.clock.later(PATIENCE_MS, () => end());
    });
    await app.busy("Asking what the machine can do with speech", arrived);
  }
  const { loading, problem, refused } = voice.get();
  if (loading) app.fail("The machine did not say what it can do with speech.");
  else if (refused ?? problem) app.fail((refused ?? problem)!);
  else run();
}
