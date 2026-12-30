/** What this client may do on a machine, in words. `docs/rights.md` says what needs which right. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Host } from "../client/types.ts";
import type { Action, App } from "./types.ts";

export type Right = NonNullable<Host["rights"]>[number];

const WHAT: Readonly<Record<Right, string>> = {
  "orchestration:read": "reading threads",
  "orchestration:operate": "working with threads",
  "settings:write": "changing its settings",
  "providers:manage": "managing its agents",
  "environment:maintain": "maintaining the machine",
  "preview:operate": "using its browser",
  "diagnostics:read": "reading its diagnostics",
  "terminal:read": "seeing its shells",
  "terminal:operate": "using its shells",
  "filesystem:read": "reading its files",
  "filesystem:write": "changing its files",
  "review:write": "writing reviews",
  "source-control:write": "changing Git and pull requests",
  "access:read": "seeing who has access",
  "access:write": "giving access to others",
  "relay:read": "seeing T3 Connect",
  "relay:write": "using T3 Connect",
  "relay:configure": "setting up T3 Connect",
};

/** Why something cannot be done there. null when it can, and while the rights are not known yet. */
export function mayNot(
  app: App,
  environmentId: EnvironmentId | undefined,
  ...needs: ReadonlyArray<Right>
): string | null {
  const host = app.overview().hosts.find((each) => each.environmentId === environmentId);
  if (!host?.rights) return null;
  const { label, rights } = host;
  const missing = needs.find((right) => !rights.includes(right));
  if (missing === undefined) return null;
  // `review:write` comes with old access and allows nothing any more.
  return rights.every((right) => right.endsWith(":read") || right === "review:write")
    ? `You may only read on ${label}. Pair again for more.`
    : `Your access to ${label} does not include ${WHAT[missing]}.`;
}

/** Says why somebody may not do this, before they have written anything for it. */
export function refused(
  app: App,
  environmentId: EnvironmentId | undefined,
  ...needs: ReadonlyArray<Right>
): boolean {
  const reason = mayNot(app, environmentId, ...needs);
  if (reason !== null) app.fail(reason);
  return reason !== null;
}

/** Why there is no machine at all where it can be done, for what asks for the machine afterwards. */
export function mayNowhere(app: App, ...needs: ReadonlyArray<Right>): string | null {
  const reasons = app
    .overview()
    .hosts.filter(({ phase }) => phase === "connected")
    .map(({ environmentId }) => mayNot(app, environmentId, ...needs));
  return reasons.every((reason) => reason !== null) ? (reasons[0] ?? null) : null;
}

/** The same actions, dim with the reason where the rights for them are missing. Without `where`: on the thread they act on. */
export const needing = (
  needs: Readonly<Record<string, Right | ReadonlyArray<Right>>>,
  actions: ReadonlyArray<Action>,
  where: (app: App) => EnvironmentId | undefined = (app) => app.target()?.ref.environmentId,
): ReadonlyArray<Action> =>
  actions.map((action) => {
    const rights = needs[action.id];
    if (rights === undefined) return action;
    return {
      ...action,
      when: (app) => {
        const possible = action.when?.(app) ?? true;
        // What does not exist here stays away, whatever the rights are.
        return possible === false
          ? false
          : (mayNot(app, where(app), ...[rights].flat()) ?? possible);
      },
    };
  });
