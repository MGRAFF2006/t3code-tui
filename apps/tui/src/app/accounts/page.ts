/** Accounts for code and issues on one machine. First of all: as whom something goes out for this repository. */
import type { Forge, RepositoryAccount } from "../../client/areas/forges/types.ts";
import type { TrackerAccount } from "../../client/areas/trackers/types.ts";
import { icon } from "../../ui/icons.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import { createFilter } from "../filter.ts";
import { createList } from "../list.ts";
import { pickPlace, type Place, placesOf } from "../tools/known.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { openForge } from "./forge.ts";
import {
  accountAt,
  accountOf,
  accountsIn,
  accountWords,
  forgesOn,
  isBroken,
  isUsed,
  keptLogins,
  ownerOf,
  programOf,
  tokenFor,
  trackerName,
  trackersOn,
} from "./known.ts";
import { connectTracker, openTracker } from "./tracker.ts";
import { hostPlace } from "../place-name.ts";

const MORE = "fold:more";
const NAMED = 4;
/** Named first of those that nobody set up. T3 has eleven. */
const KNOWN = ["GitHub", "GitLab", "Linear", "Jira", "Bitbucket"];

export interface AccountsPage extends Page {
  readonly switchPlace: () => void;
  readonly refresh: () => void;
}

/** The row on the page of the forge that decided it. */
function rowOf({ because, name, repository }: RepositoryAccount): string | null {
  const host = repository?.host ?? "";
  switch (because) {
    case "token":
      return `login:${host}`;
    case "app":
      return `app:${host}`;
    case "variable":
      return `variable:${host}`;
    case "repository":
    case "owner":
      return `rule:${host}:${because}:${name}`;
    case "off":
      return `on:${host}`;
    default:
      return `account:${host}`;
  }
}

export function createAccountsPage(app: App, start: Place): AccountsPage {
  let place = start;
  let isOpen = false;
  let narrow = false;
  const filter = createFilter(app, "A forge or a tracker");
  const isLooking = () => filter.query() !== "";
  const forges = () => forgesOn(app, place.host.environmentId);
  const trackers = () => trackersOn(app, place.host.environmentId);
  const account = () => accountOf(app, place);
  const reads = () =>
    trackers()
      .get()
      .accounts.flatMap((one) => {
        const parts = one.projects.find(({ projectId }) => projectId === place.project?.id)?.parts;
        return parts ? [{ one, parts }] : [];
      })[0] ?? null;
  const forgeOf = (key: string | null) =>
    forges()
      .get()
      .forges.find(({ kind }) => `forge:${kind}` === key) ?? null;
  const trackerOf = (key: string | null) =>
    trackers()
      .get()
      .accounts.find(({ id }) => `tracker:${id}` === key) ?? null;

  const row = (
    key: string,
    title: string,
    columns: ReadonlyArray<Span>,
    more: Partial<Extract<Item, { kind: "row" }>> = {},
  ): Item => ({ kind: "row", key, icon: null, title, tone: "normal", columns, ...more });

  const answer = (): ReadonlyArray<Item> => {
    const now = account();
    const from = reads();
    if (now === null || (now.repository === null && from === null)) return [];
    const way = now.pushes === null ? "" : `, over ${now.pushes === "ssh" ? "SSH" : "HTTPS"}`;
    return [
      { kind: "heading", text: `For ${now.repository?.name ?? place.project?.title ?? ""}` },
      ...(now.repository === null
        ? []
        : [
            row("goes", narrow ? "Comments and merges" : "Comments, reviews and merges", [
              now.account === null
                ? quiet(accountWords(now))
                : { text: accountWords(now), style: { bold: true } },
            ]),
            row("pushes", "Pushes", [{ text: `with Git's own access${way}` }]),
          ]),
      ...(from === null
        ? []
        : [
            row("issues", "Issues from", [
              { text: `${trackerName(from.one)}: ${from.parts.join(", ")}` },
            ]),
          ]),
    ];
  };

  const detailsOf = (forge: Forge): string => {
    const accounts = accountsIn(forge);
    const rules = forge.hosts.reduce((sum, each) => sum + each.rules.length, 0);
    const some = [
      ...(accounts > 1 ? [count(accounts, "account")] : []),
      ...(rules > 0 ? [count(rules, "exception")] : []),
    ];
    if (some.length > 0) return some.join(", ");
    const [host, ...others] = [
      ...new Set([
        ...forge.hosts.map((each) => each.host),
        ...(forge.token === null ? [] : keptLogins(forge).map(({ id }) => id)),
      ]),
    ].filter((each) => each !== forge.token?.host);
    return host === undefined ? "" : others.length > 0 ? `${host} and others` : host;
  };
  const edgeOf = (forge: Forge): string => {
    if (forge.state === "off") return "off";
    if (forge.state === "missing") return `${programOf(forge) ?? "its program"} is missing`;
    const [host] = forge.hosts;
    const hasToken = keptLogins(forge).length > 0;
    if (forge.state === "not signed in") return hasToken ? "refused" : "signed out";
    if (hasToken && (!host || tokenFor(forge, host.host))) return "saved token";
    if (forge.app?.signedIn === true && host?.rules.length === 0) return "T3's app";
    return (host && accountAt(host)) ?? (forge.state === "unknown" ? "not known" : "signed in");
  };
  const forgeRow = (forge: Forge): Item => {
    const bad = isBroken(forge);
    return row(
      `forge:${forge.kind}`,
      forge.name,
      [bad ? inked(edgeOf(forge), "woke") : { text: edgeOf(forge) }],
      {
        note: detailsOf(forge) || undefined,
        icon: bad ? icon("input") : forge.state === "ready" ? icon("done") : null,
        tone: forge.state === "off" ? "quiet" : "normal",
      },
    );
  };
  const trackerRow = (one: TrackerAccount): Item => {
    const bad = one.state === "rejected";
    const projects = one.projects.length;
    return row(
      `tracker:${one.id}`,
      trackerName(one),
      [bad ? inked("key refused", "woke") : { text: one.account ?? "" }],
      {
        icon: icon(bad ? "input" : "done"),
        note: projects === 0 ? "no project yet" : count(projects, "project"),
      },
    );
  };
  const used = () => forges().get().forges.filter(isUsed);
  const connected = () =>
    trackers()
      .get()
      .accounts.filter(({ state }) => state !== "not connected");
  const locked = () => forges().get().locked ?? trackers().get().locked;

  /** While somebody looks for one, only what fits, and all of it in the open. */
  const items = () =>
    isLooking()
      ? parts().filter(
          (item) =>
            item.kind === "row" &&
            filter.fits(`${item.title} ${item.note ?? ""} ${item.columns[0]?.text ?? ""}`),
        )
      : parts();
  const parts = (): ReadonlyArray<Item> => {
    const code = forges().get();
    const issues = trackers().get();
    if (code.loading && issues.loading)
      return [{ kind: "heading", text: `Asking ${place.host.label}` }];
    const all = [
      ...code.forges
        .filter((forge) => !isUsed(forge))
        .map((forge) => ({
          name: forge.name,
          item: row(`forge:${forge.kind}`, forge.name, [quiet("")], { tone: "quiet" }),
        })),
      ...issues.accounts
        .filter(({ state }) => state === "not connected")
        .map((one) => ({
          name: one.name,
          item: row(`tracker:${one.id}`, one.name, [quiet("")], { tone: "quiet" }),
        })),
    ];
    const rank = (name: string) => {
      const at = KNOWN.indexOf(name.split(" ")[0]!);
      return at < 0 ? KNOWN.length : at;
    };
    const free = all.toSorted((a, b) => rank(a.name) - rank(b.name));
    const names = free.map(({ name }) => name);
    const first = names.length > NAMED + 1 ? names.slice(0, NAMED) : names.slice(0, -1);
    const rest = names.length - first.length;
    const last = rest === 1 ? names.at(-1) : `${rest} others`;
    const note = locked();
    return [
      ...(note === null ? [] : [{ kind: "heading" as const, text: note }]),
      ...answer(),
      {
        kind: "heading",
        text: code.problem ?? (code.loading ? "Accounts, still asking" : "Accounts"),
      },
      ...used().map(forgeRow),
      ...(used().length === 0 && !code.loading && code.problem === null
        ? [row("none", "No account for code yet", [quiet("")], { tone: "quiet" })]
        : []),
      ...(issues.problem !== null
        ? [{ kind: "heading" as const, text: issues.problem }]
        : connected().length === 0
          ? []
          : [{ kind: "heading" as const, text: "Issue trackers" }, ...connected().map(trackerRow)]),
      ...(free.length === 0
        ? []
        : [
            {
              kind: "fold" as const,
              key: MORE,
              label: `Connect ${[...(first.length > 0 ? [first.join(", ")] : []), last].join(" or ")}`,
              open: isOpen,
            },
            ...(isOpen || isLooking() ? free.map(({ item }) => item) : []),
          ]),
    ];
  };

  const enter = () => {
    filter.settle();
    const mark = list.mark();
    const { host, project } = place;
    const forge = forgeOf(mark);
    const tracker = trackerOf(mark);
    const now = account();
    if (mark === MORE) {
      isOpen = !isOpen;
      app.redraw();
    } else if (mark === "goes" && now?.repository)
      openForge(app, host, now.repository.forge, rowOf(now));
    else if (mark === "issues") {
      const from = reads();
      if (from && project) openTracker(app, host, from.one.id, `project:${project.id}`);
    } else if (mark === "none") {
      isOpen = true;
      app.redraw();
    } else if (forge) openForge(app, host, forge.kind);
    else if (tracker?.state === "not connected") connectTracker(app, host, tracker);
    else if (tracker) openTracker(app, host, tracker.id);
  };
  const enterWords = (): string | null => {
    const mark = list.mark();
    if (mark === MORE) return isOpen ? "close" : "open";
    if (mark === "pushes") return null;
    if (mark === "goes" || mark === "issues") return "go to it";
    if (mark === "none") return "connect one";
    return trackerOf(mark)?.state === "not connected" ? "connect" : "change";
  };

  const why = (now: RepositoryAccount): string => {
    const { because, name, repository, appReaches } = now;
    if (repository === null) return "";
    const { host, forge, forgeName } = repository;
    const outside =
      appReaches === false ? `T3's app is not let into ${ownerOf(repository.name)}. ` : "";
    const one = forgeOf(`forge:${forge}`);
    const program = (one && programOf(one)) ?? "its program";
    if (now.problem !== null) return now.problem;
    if (now.account === null && !now.asking && because !== "off" && because !== "nothing")
      return `T3 cannot say for ${forgeName} whose account it uses.`;
    switch (because) {
      case "token":
        return "A saved token counts before every account.";
      case "app":
        return "T3's app is let into it, and counts before the account.";
      case "variable":
        return `${name} on ${place.host.label} counts before every account.`;
      case "repository":
      case "owner":
        return `${outside}The exception for ${name} says so.`;
      case "chosen":
        return `${outside}It is the account of ${host}.`;
      case "active":
        return `${outside}It is the active account of ${program} for ${host}.`;
      case "off":
        return `T3 is not to use ${host}.`;
      case "nothing":
        return `Nobody is signed in to ${host} on ${place.host.label}.`;
      default:
        return "";
    }
  };

  const page: AccountsPage = {
    key: "accounts",
    title: () => ({ text: "Code and issues", where: hostPlace(app, place.host), always: true }),
    places: () =>
      filter.typing() ? ["accounts:write", "accounts", "write"] : ["accounts", "read"],
    marked: () => ["accounts"],
    hints: (): ReadonlyArray<HintEntry> => {
      const words = enterWords();
      if (filter.typing()) return filter.hints(words ?? "open");
      return [
        "page.step",
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        "accounts.place",
        "page.filter",
        "page.back",
      ];
    },
    status: () => {
      const all = used();
      const bad =
        all.filter(isBroken).length +
        connected().filter(({ state }) => state === "rejected").length;
      const accounts =
        all.reduce((sum, forge) => sum + Math.max(accountsIn(forge), isBroken(forge) ? 0 : 1), 0) +
        connected().filter(({ state }) => state === "connected").length;
      return {
        left: isLooking()
          ? [quiet("Filter "), { text: filter.query() }]
          : bad === 0
            ? []
            : [quiet(`${bad} to look at`)],
        right: accounts === 0 ? [] : [quiet(count(accounts, "account"))],
      };
    },
    line: filter.line,
    back: filter.back,
    body: (surface, view) => {
      narrow = surface.width < 66;
      return list.body(surface, view);
    },
    foot: () => {
      const mark = list.mark();
      const now = account();
      if (mark === "goes" && now) return [{ text: why(now) }];
      if (mark === "pushes")
        return [quiet(`Git decides this on ${place.host.label}, whatever is chosen here.`)];
      if (mark === "issues") return [quiet("What T3 lists as the issues of this project.")];
      const forge = forgeOf(mark);
      if (forge) return [quiet(forge.detail ?? forge.line)];
      const tracker = trackerOf(mark);
      return tracker ? [quiet(tracker.line)] : [];
    },
    switchPlace: () =>
      pickPlace(app, place, "Code and issues of", (next) => {
        place = next;
        isOpen = false;
        app.redraw();
      }),
    refresh: () => {
      forges().refresh();
      trackers().refresh();
      app.say(`Asking ${place.host.label} again.`);
    },
    get moves() {
      return {
        ...list.moves,
        ...filter.moves(),
        copy: () => {
          const now = account();
          if (list.mark() === "goes" && now?.account) app.copy(now.account, "Account");
        },
      };
    },
  };
  const list = createList(app, {
    id: "accounts",
    items,
    columns: 1,
    empty: () => (isLooking() ? "Nothing here is called that." : "This machine knows no forge."),
    enter,
  });
  return page;
}

/** The project of the thread somebody looks at, otherwise the machine. */
export function openAccounts(app: App): void {
  const all = placesOf(app);
  const at = app.target();
  const place =
    all.find(
      ({ host, project }) =>
        at !== null && host.environmentId === at.ref.environmentId && project?.id === at.projectId,
    ) ??
    all.find(({ host }) => host.environmentId === at?.ref.environmentId) ??
    all[0];
  if (place) app.push(createAccountsPage(app, place));
}
