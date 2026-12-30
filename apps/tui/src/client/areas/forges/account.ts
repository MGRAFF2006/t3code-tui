/** Why T3 acts as somebody for one repository, by its settings. As whom, only T3 says. Pure. */
import type { Forge, RepositoryAccount } from "./types.ts";

/** Clone, fetch and push are Git's own business: only the way there is known, never the account. */
export const pushWay = (remote: string): RepositoryAccount["pushes"] =>
  /^https?:\/\//iu.test(remote)
    ? "https"
    : /^(?:ssh|git\+ssh):\/\//iu.test(remote) || /^[^/\s]+:(?!\/\/)/u.test(remote)
      ? "ssh"
      : null;

interface Reason {
  /** Whom the settings name. null for a token and the like, which name nobody. */
  readonly account: string | null;
  readonly because: NonNullable<RepositoryAccount["because"]>;
  readonly name: string;
}
/** The reason beside T3's own answer, and none when the two do not fit. */
export const explained = (
  { account, because, name }: Reason,
  told: string | null,
): Pick<RepositoryAccount, "account" | "because" | "name"> =>
  told === null ||
  account?.toLowerCase() === told.toLowerCase() ||
  (account === null && because !== "off" && because !== "nothing")
    ? { account: told, because, name }
    : { account: told, because: null, name: "" };

/**
 * The order of the server, which no client package has: a saved token, the exception for the repository or for its owner,
 * T3's app where it reaches the repository, a variable of the server, then the account chosen for the host and the active
 * one of its program. A variable puts the exceptions out of use. An account that is signed out is passed over.
 * packages/source-control-github/src/server/GitHubRequestPolicy.ts (`choose`) and GitHubCredentials.ts (`lookup`)
 */
export function reasonFor(
  forge: Forge,
  at: { readonly host: string; readonly repository: string },
  /** null while nobody knows. */
  appReaches: boolean | null,
): Reason {
  const host = forge.hosts.find((one) => one.host === at.host);
  if (forge.state === "off" || host?.on === false)
    return { account: null, because: "off", name: at.host };
  const isKept = (id: string) => {
    const now = forge.logins.find((login) => login.id === id)?.now;
    return now !== undefined && (now.kind === "text" ? now.value !== "" : now.kind !== "none");
  };
  // A forge without a program of its own, such as Bitbucket, has nothing but what was written down.
  if (forge.token === null ? forge.logins.some(({ id }) => isKept(id)) : isKept(at.host))
    return { account: null, because: "token", name: at.host };
  const repository = at.repository.toLowerCase();
  const usable = (account: string | null | undefined): account is string =>
    account != null && host?.accounts.includes(account) === true;
  const ruleOf = (kind: "repository" | "owner", name: string) =>
    host?.variable === null
      ? host.rules.find((rule) => rule.kind === kind && rule.name.toLowerCase() === name)
      : undefined;
  const own = ruleOf("repository", repository);
  if (own && usable(own.account))
    return { account: own.account, because: "repository", name: own.name };
  const owner = ruleOf("owner", repository.slice(0, repository.lastIndexOf("/")));
  if (owner && usable(owner.account))
    return { account: owner.account, because: "owner", name: owner.name };
  if (forge.app?.signedIn === true && forge.app.host === at.host && appReaches !== false)
    return { account: null, because: "app", name: forge.app.name };
  if (!host) return { account: null, because: "nothing", name: at.host };
  if (host.variable !== null) return { account: null, because: "variable", name: host.variable };
  if (usable(host.chosen)) return { account: host.chosen, because: "chosen", name: host.host };
  return usable(host.active)
    ? { account: host.active, because: "active", name: host.host }
    : { account: null, because: "nothing", name: host.host };
}
