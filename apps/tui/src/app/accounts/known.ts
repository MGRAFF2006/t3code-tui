/** What a machine says about its accounts for code and issues. It stays open once somebody looked at it. */
import type {
  Forge,
  ForgeHost,
  RepositoryAccount,
  RepositoryAccountHandle,
} from "../../client/areas/forges/types.ts";
import type { TrackerAccount } from "../../client/areas/trackers/types.ts";
import type { Host } from "../../client/types.ts";
import { keptOpen } from "../kept-open.ts";
import type { Place } from "../tools/known.ts";
import type { App } from "../types.ts";

export const forgesOn = keptOpen((app, environmentId) => app.client.forges(environmentId));
export const trackersOn = keptOpen((app, environmentId) => app.client.trackers(environmentId));

const opened = new WeakMap<App, Map<string, RepositoryAccountHandle>>();
/** As whom T3 acts for the repository of a project. null without one. */
export function accountOf(app: App, { host, project }: Place): RepositoryAccount | null {
  if (project === null) return null;
  const all = opened.get(app) ?? new Map<string, RepositoryAccountHandle>();
  opened.set(app, all);
  const key = `${host.environmentId}:${project.id}`;
  const known = all.get(key);
  if (known) return known.get();
  const handle = app.client.repositoryAccount(host.environmentId, project.id);
  handle.subscribe(() => app.redraw("data"));
  all.set(key, handle);
  return handle.get();
}

/** What T3 says, in words. It never says a name that T3 did not. */
export function accountWords({
  account,
  asking,
  because,
  loading,
}: Pick<RepositoryAccount, "account" | "asking" | "because" | "loading">): string {
  if (account !== null) return account;
  if (because === "off") return "not from T3, it is off";
  if (loading || asking) return "asking";
  if (because === "token") return "with the saved token";
  if (because === "app") return "with T3's app";
  return because === "nothing" ? "nobody is signed in" : "T3 does not say";
}

/** `gh`, from `gh auth login`. */
export const programOf = ({ token }: Forge): string | null =>
  token === null ? null : (token.command.split(" ")[0] ?? null);
export const ownerOf = (repository: string) => repository.slice(0, repository.lastIndexOf("/"));

const isKept = ({ now }: Forge["logins"][number]) =>
  now.kind === "text" ? now.value !== "" : now.kind !== "none";
export const keptLogins = ({ logins }: Forge) => logins.filter(isKept);
export const tokenFor = (forge: Forge, host: string) =>
  forge.token === null ? undefined : keptLogins(forge).find(({ id }) => id === host);

/** Somebody signed in or wrote something down, so it has a row of its own. */
export const isUsed = (forge: Forge) =>
  forge.state === "ready" ||
  forge.state === "off" ||
  forge.app?.signedIn === true ||
  keptLogins(forge).length > 0 ||
  forge.hosts.some(
    ({ accounts, broken, rules }) => accounts.length + broken.length + rules.length > 0,
  );
/** It was set up and does not work. */
export const isBroken = (forge: Forge) => isUsed(forge) && forge.state === "not signed in";

export const accountsIn = (forge: Forge) =>
  forge.hosts.reduce((sum, { accounts }) => sum + accounts.length, 0);
/** The account of a host where no exception holds. */
export const accountAt = ({ chosen, active }: ForgeHost) => chosen ?? active;

export const trackerName = ({ name, workspace }: TrackerAccount) =>
  workspace === null ? name : `${name} ${workspace}`;
export const projectsOn = (app: App, host: Host) =>
  app
    .overview()
    .projects.filter(
      ({ environmentId, scratch, archived }) =>
        environmentId === host.environmentId && !scratch && !archived,
    );
