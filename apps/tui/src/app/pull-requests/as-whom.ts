/** As whom a merge, a review or a comment goes out. Only what T3 itself answers is said, never what the settings suggest. */
import type { ForgesState, RepositoryAccount } from "../../client/areas/forges/types.ts";
import type { PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { App } from "../types.ts";

/** The parts of a reference that say which repository it is in. */
export type Where = Pick<PullRequestRef, "environmentId" | "projectId" | "host" | "repository">;

interface Live {
  readonly account: { readonly get: () => RepositoryAccount };
  readonly forges: { readonly get: () => ForgesState };
}
const opened = new WeakMap<App["client"], Map<string, Live>>();
/** Stays open once a page asked, so that the question before a merge has the answer already. */
function liveOf(app: App, { environmentId, projectId }: Where): Live {
  const all = opened.get(app.client) ?? new Map<string, Live>();
  opened.set(app.client, all);
  const key = `${environmentId}:${projectId}`;
  const known = all.get(key);
  if (known) return known;
  const account = app.client.repositoryAccount(environmentId, projectId);
  const forges = app.client.forges(environmentId);
  account.subscribe(() => app.redraw("data"));
  forges.subscribe(() => app.redraw("data"));
  const live = { account, forges };
  all.set(key, live);
  return live;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const WITH: Partial<Record<NonNullable<RepositoryAccount["because"]>, string>> = {
  token: "with the saved token",
  app: "with T3's app",
};

export interface AsWhom {
  /** `It goes out as judo-club.` Empty while T3 asks, and where it does not tell. */
  readonly sentence: () => string;
  /** `as judo-club`, only where the machine has several accounts for the forge. Else it is no news. */
  readonly short: () => string;
}

export function asWhom(app: App, where: Where): AsWhom {
  const { account, forges } = liveOf(app, where);
  const now = () => {
    const known = account.get();
    const { repository } = known;
    // A project can show a pull request of another repository, and that one may have another account.
    return repository !== null &&
      !known.asking &&
      same(repository.host, where.host) &&
      same(repository.name, where.repository)
      ? { ...known, repository }
      : null;
  };
  const words = (known: RepositoryAccount) =>
    known.account === null ? ((known.because && WITH[known.because]) ?? "") : `as ${known.account}`;
  return {
    sentence: () => {
      const known = now();
      if (!known) return "";
      if (known.problem !== null) return known.problem;
      const said = words(known);
      return said === "" ? "" : `It goes out ${said}.`;
    },
    short: () => {
      const known = now();
      const host = known
        ? forges
            .get()
            .forges.find(({ kind }) => kind === known.repository.forge)
            ?.hosts.find((each) => same(each.host, known.repository.host))
        : undefined;
      return known && host && host.accounts.length > 1 ? words(known) : "";
    },
  };
}
