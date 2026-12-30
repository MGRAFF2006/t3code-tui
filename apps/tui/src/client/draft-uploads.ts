/** The interface's side of uploads: tells the worker what drafts hold, again when a new one took over. */
import { createSignal } from "./signal.ts";
import type { UploadStates } from "./areas/attachments/types.ts";
import type { DraftFiles } from "./drafts.ts";
import type { Bridge } from "./worker/bridge.ts";
import type { WantedFile } from "./worker/protocol.ts";

export function draftUploads(
  /** The worker starts after the drafts are read. */
  bridge: () => Bridge,
): Pick<DraftFiles, "uploads" | "want" | "retry"> {
  const uploads = createSignal<UploadStates>({});
  let wanted: ReadonlyArray<WantedFile> = [];
  let watching = false;
  const ask = () => void bridge().call("wantUploads", [wanted]);
  return {
    uploads,
    want: (files) => {
      if (files.length === 0 && wanted.length === 0) return;
      wanted = files;
      if (!watching) {
        watching = true;
        const watch = bridge().watch("uploads", [], { files: {} as UploadStates });
        watch.subscribe(() => {
          const { files: states } = watch.get();
          uploads.set(states);
          // The worker answers every wish at once with a state, so none at all means that it is a new one.
          if (wanted.length > 0 && Object.keys(states).length === 0) ask();
        });
      }
      ask();
    },
    retry: (id) => void bridge().call("retryUpload", [id]),
  };
}
