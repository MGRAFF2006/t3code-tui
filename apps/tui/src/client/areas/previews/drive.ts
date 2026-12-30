/**
 * Steers a tab as a person who watches it does: over T3's stream of its pictures, with control taken for as long as it needs.
 * An agent that has it waits meanwhile, so the interface asks before it takes a tab from one.
 */
// oxlint-disable effecttsgo/global-timers -- a socket with deadlines, outside of any Effect runtime
import {
  createPreviewStreamClient,
  PREVIEW_STREAM_BASE_PATH,
  type PreviewStreamClient,
  type PreviewStreamControl,
  type PreviewStreamInput,
} from "@t3tools/client-runtime/preview/server-browser-stream";
import { resolveDeviceHubAccess } from "@t3tools/client-runtime/state/deviceHubAccess";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import type { Asker } from "../../ask.ts";
import { failure, notConnected } from "../../errors.ts";
import type { Failure } from "../../types.ts";

const PATIENCE_MS = 20_000;
/** A picture is taken after the page had a moment to draw what came last. */
const DRAWN_MS = 700;
/** As large as T3 streams a page. */
const LARGEST = 3_840;

export interface Driver {
  readonly send: (input: PreviewStreamInput) => boolean;
  /** Gives control back and leaves. */
  readonly stop: () => void;
}
interface Target {
  readonly environmentId: EnvironmentId;
  readonly threadId: string;
  readonly tabId: string;
}

async function attach(
  { atoms, registry, hostLabel }: Asker,
  { environmentId, threadId, tabId }: Target,
  events: {
    readonly onControl?: (control: PreviewStreamControl) => void;
    readonly onFrame?: (jpeg: ArrayBuffer) => void;
    readonly onEnd: (why: string) => void;
  },
): Promise<PreviewStreamClient | Failure> {
  const prepared = Option.getOrNull(
    registry.get(atoms.session.preparedConnectionValueAtom(environmentId)),
  );
  if (prepared === null) return failure(notConnected(hostLabel(environmentId)));
  const access = await atoms
    .run(registry, resolveDeviceHubAccess({ prepared, hubBasePath: PREVIEW_STREAM_BASE_PATH }))
    .catch(() => null);
  if (access === null) return failure("The browser of this machine did not let us in.");
  const wantsFrames = events.onFrame !== undefined;
  return createPreviewStreamClient(
    {
      access,
      threadId,
      tabId,
      maxWidth: wantsFrames ? LARGEST : 16,
      maxHeight: wantsFrames ? LARGEST : 16,
      paused: !wantsFrames,
      interactive: !wantsFrames,
    },
    {
      onFrame: (jpeg) => events.onFrame?.(jpeg),
      onViewport: () => {},
      onControl: (control) => events.onControl?.(control),
      onConnectedChange: () => {},
      onUnauthorized: () =>
        events.onEnd("Your access does not include the browser of this machine."),
      onGone: () => events.onEnd("This tab is not there any more."),
      onHostSetup: ({ command }) =>
        events.onEnd(`This machine first needs \`${command}\` for T3's browser.`),
      onUnavailable: (reason) => events.onEnd(reason || "T3's browser cannot start there."),
    },
  );
}

const isClient = (value: PreviewStreamClient | Failure): value is PreviewStreamClient =>
  "send" in value;

/** Comes back once the tab is ours. `lost`: somebody ended it, or the tab went away. */
export function takeTab(
  services: Asker,
  target: Target,
  lost: () => void,
): Promise<{ readonly ok: true; readonly driver: Driver } | Failure> {
  return new Promise((resolve) => {
    let client: PreviewStreamClient | null = null;
    let state: "asking" | "ours" | "over" = "asking";
    const end = (why: string) => {
      if (state === "over") return;
      const wasOurs = state === "ours";
      state = "over";
      clearTimeout(limit);
      client?.stop();
      if (wasOurs) lost();
      else resolve(failure(why));
    };
    const limit = setTimeout(() => end("The tab did not answer in time."), PATIENCE_MS);
    let asked = false;
    const onControl = (control: PreviewStreamControl) => {
      if (!control.canOperate) end("Your access does not include steering this browser.");
      else if (control.controller === "you") {
        if (state !== "asking") return;
        state = "ours";
        clearTimeout(limit);
        resolve({
          ok: true,
          driver: {
            send: (input) => client?.send(input) ?? false,
            stop: () => {
              if (state === "over") return;
              state = "over";
              client?.send({ type: "releaseControl" });
              client?.stop();
            },
          },
        });
      } else if (state === "ours") end("");
      else if (control.controller === "another-viewer" && asked)
        end("Somebody else has control of this tab.");
      else if (!asked) {
        asked = true;
        // The answer can come before the client is ours to use.
        queueMicrotask(() => client?.send({ type: "takeControl" }));
      }
    };
    void attach(services, target, { onControl, onEnd: end }).then((made) => {
      if (!isClient(made)) end(made.message);
      else if (state === "over") made.stop();
      else client = made;
    });
  });
}

/** What the page shows now, as a JPEG. Watching needs no control. */
export function pictureOf(
  services: Asker,
  target: Target,
): Promise<{ readonly ok: true; readonly bytes: Uint8Array } | Failure> {
  return new Promise((resolve) => {
    let client: PreviewStreamClient | null = null;
    let last: Uint8Array | null = null;
    let over = false;
    let drawn: ReturnType<typeof setTimeout> | null = null;
    const end = (answer: { readonly ok: true; readonly bytes: Uint8Array } | Failure) => {
      if (over) return;
      over = true;
      clearTimeout(limit);
      if (drawn !== null) clearTimeout(drawn);
      client?.stop();
      resolve(answer);
    };
    const limit = setTimeout(
      () => end(last ? { ok: true, bytes: last } : failure("The page sent no picture in time.")),
      PATIENCE_MS,
    );
    void attach(services, target, {
      onFrame: (jpeg) => {
        last = new Uint8Array(jpeg);
        // The first one can be from before the last change.
        drawn ??= setTimeout(() => end({ ok: true, bytes: last! }), DRAWN_MS);
      },
      onEnd: (why) => end(failure(why)),
    }).then((made) => {
      if (!isClient(made)) end(made);
      else if (over) made.stop();
      else client = made;
    });
  });
}
