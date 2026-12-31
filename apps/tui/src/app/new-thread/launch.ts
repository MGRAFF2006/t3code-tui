/** Sends what starts one thread or several, where T3 or the person wants them. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import type { Begun, Flight } from "./kept.ts";
import { withLayout } from "./layout.ts";
import { placed, type Spot } from "./placement.ts";

type Start = Parameters<App["client"]["startThread"]>[0];

export function launch(
  app: App,
  start: {
    /** One for each model. They differ in nothing else. */
    readonly inputs: ReadonlyArray<Start>;
    readonly sent: Begun;
    readonly group: { readonly id: string; readonly name: string } | null;
    /** T3 chooses the machine for this model. null: it starts where it was written. */
    readonly place: { readonly for: ModelSelection | null } | null;
    /** What was typed since. */
    readonly typed: () => string;
    readonly flight: () => Flight | null;
    readonly keep: (flight: Flight) => void;
    /** `listed`: T3 refused the message, so it stands in the list for now. */
    readonly failed: (
      since: string,
      reason: string | null,
      listed: ReadonlyArray<ThreadRef>,
    ) => void;
    /** `failure`: why some of them did not start. */
    readonly started: (
      started: ReadonlyArray<ThreadRef>,
      since: string,
      failure: string | null,
    ) => void;
  },
): void {
  const { client } = app;
  const { inputs, sent, group, typed } = start;
  const { environmentId, projectId, text } = sent;
  const count = inputs.length;
  const isHere = app.here();

  const join = async (started: Awaited<ReturnType<App["client"]["startThread"]>>) => {
    if (!started.ok || !group) return started;
    const joined = await client.setGroup([started.ref], { id: group.id });
    // The thread runs all the same, so this must not look like a start that failed.
    if (!joined.ok) app.whenQuiet(`It is not in ${group.name}. ${joined.message}`);
    return started;
  };
  const box = client.newDraft(environmentId, projectId);
  const files = box.attachments.get();
  const send = async (at: Spot, allowed: RuntimeMode | null, failed: typeof start.failed) => {
    const all = await app.busy(
      count === 1 ? "Starting" : `Starting ${count} threads`,
      Promise.all(
        inputs.map((input, index) =>
          client
            .startThread({
              ...input,
              ...at,
              ...(allowed !== null && { runtimeMode: allowed }),
              ...(index > 0 && files.length > 0 && { attachments: client.copyFiles(files) }),
            })
            .then(join),
        ),
      ),
    );
    const refused = all.find((each) => !each.ok);
    const reason = refused && !refused.ok ? refused.message : null;
    const started = all.flatMap((each) => (each.ok ? [each.ref] : []));
    const listed = all.flatMap((each) => (!each.ok && each.listed ? [each.listed] : []));
    if (started.length === 0) failed(typed(), reason, listed);
    else start.started(started, typed(), reason);
  };
  /** `allowed`: what holds on the machine it goes to. null: what stands in the input. */
  const begin = (at: Spot, allowed: RuntimeMode | null) => {
    const isMoved = at.environmentId !== environmentId;
    const flight = start.flight();
    if (isMoved && flight) {
      // The client sends what stands in the box of the place it starts in.
      client.newDraft(environmentId, projectId).set("");
      client.newDraft(at.environmentId, at.projectId).set(text);
      start.keep({ ...flight, begun: { ...sent, ...at } });
    }
    const failed: typeof start.failed = (since, reason, listed) => {
      if (isMoved) client.newDraft(at.environmentId, at.projectId).set("");
      // Those of a stored message come back with it.
      if (listed.length === 0) box.putBack(files);
      if (isMoved && flight) start.keep({ ...flight, begun: sent });
      start.failed(since, reason, listed);
    };
    if (inputs[0]?.workspace.kind === "worktree")
      void withLayout(
        app,
        at.environmentId,
        at.projectId,
        () => void send(at, allowed, failed),
        () => failed(typed(), null, []),
        isHere,
      );
    else void send(at, allowed, failed);
    app.redraw();
  };
  const here = { environmentId, projectId };
  if (start.place)
    void placed(app, here, start.place.for, inputs[0]?.runtimeMode ?? null).then(
      ({ allowed, ...at }) => begin(at, allowed),
    );
  else begin(here, null);
}
