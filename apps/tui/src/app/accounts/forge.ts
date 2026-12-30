/** The accounts of one forge on one machine, as rows of the settings page, and the order in which T3 takes them. */
import type { Forge, ForgeHost, Forges } from "../../client/areas/forges/types.ts";
import type { Host } from "../../client/types.ts";
import { confirmed, SILENT } from "../confirm.ts";
import { count } from "../format.ts";
import { connectedHosts } from "../machine-list.ts";
import { createSettingsPage } from "../preferences/page.ts";
import type { Owner, Scope, Setting } from "../preferences/types.ts";
import { askSecret, secretWords } from "../secrets/ask.ts";
import type { App } from "../types.ts";
import { type Desk, LATER, type Rule, ruleName } from "./desk.ts";
import { accountAt, accountsIn, forgesOn, keptLogins, programOf, tokenFor } from "./known.ts";
import { addRule, pickAccount, pickRuleAccount } from "./rules.ts";
import { askOtherHost, askToken, openApp, takeAwayToken } from "./tokens.ts";
import { hostPlace } from "../place-name.ts";

const nothing = () => {};
const PLAIN = { changed: false, usual: "", reset: nothing } as const;

function hostRows(desk: Desk, host: ForgeHost, several: boolean): ReadonlyArray<Setting> {
  const { app, at, live, forge, locked, program } = desk;
  const { kind, app: t3 } = forge;
  const name = host.host;
  const token = tokenFor(forge, name);
  const hasApp = t3?.signedIn === true && t3.host === name;
  const first = token ? "The token below counts" : host.variable && `${host.variable} counts`;
  // The app counts before the account and not before an exception (GitHubRequestPolicy.ts).
  const overRules = first ? `${first} before this.` : null;
  const overAccount =
    overRules ?? (hasApp ? "T3's app counts before this, where it is let in." : null);
  const uses = token
    ? "token"
    : host.variable !== null && !hasApp
      ? "variable"
      : hasApp
        ? "app"
        : "account";
  const exceptions = several ? `Exceptions on ${name}` : "Exceptions";
  const order = several ? `What counts first on ${name}` : "What counts first";
  const someone = accountAt(host);

  const rule = (one: Rule): Setting => ({
    id: `rule:${name}:${one.kind}:${one.name}`,
    group: exceptions,
    name: ruleName(one),
    value: one.account,
    about: host.accounts.includes(one.account)
      ? one.kind === "owner"
        ? `For every repository of ${one.name}, unless one has its own.`
        : "For this repository, whatever its owner has."
      : `${one.account} is not signed in, so T3 passes over this.`,
    idle: overRules,
    changed: true,
    usual: "",
    away: "take away",
    locked,
    change: { kind: "open", run: () => pickRuleAccount(desk, host, one) },
    reset: () => {
      void app.act(() => live.setRule(kind, name, one, null), {
        say: `The exception for ${one.name} is gone.`,
        undo: () => live.setRule(kind, name, one, one.account),
      });
      return SILENT;
    },
  });

  return [
    {
      id: `account:${name}`,
      group: name,
      name: "Account",
      terms: [...host.accounts],
      value:
        host.chosen ??
        (host.active === null ? "nobody is signed in" : `${host.active}, as ${program} has it`),
      about:
        overAccount !== null ? "" : (host.note ?? `Where no exception says otherwise. ${LATER}`),
      idle: host.on ? overAccount : `T3 is not to use ${name}.`,
      changed: host.chosen !== null,
      usual: `as ${program} has it`,
      locked,
      change: { kind: "open", run: () => pickAccount(desk, host) },
      reset: () => {
        void app.act(() => live.chooseAccount(kind, name, null), {
          say: `${name}: as ${program} has it.`,
          undo: () => live.chooseAccount(kind, name, host.chosen),
        });
        return SILENT;
      },
    },
    {
      id: `on:${name}`,
      group: name,
      name: "Used by T3",
      value: host.on ? "yes" : "no",
      about: "Without it T3 lists nothing from there and does nothing there. Git still works.",
      changed: !host.on,
      usual: "yes",
      locked,
      change: {
        kind: "flip",
        to: host.on ? "no" : "yes",
        set: () =>
          app.act(() => live.turnHost(kind, name, !host.on), {
            undo: () => live.turnHost(kind, name, host.on),
          }),
      },
      reset: () => app.act(() => live.turnHost(kind, name, true)),
    },
    ...(host.takesRules
      ? [
          ...host.rules.map(rule),
          {
            ...PLAIN,
            id: `add:${name}`,
            group: exceptions,
            name: "Add exception",
            value: "",
            about: "Another account for one owner or one repository.",
            enter: "add one",
            locked,
            change: { kind: "open" as const, run: () => addRule(desk, host) },
          },
        ]
      : []),
    ...tokenRow(desk, name, order, "Token", uses === "token"),
    ...(t3?.host === name
      ? [
          {
            ...PLAIN,
            id: `app:${name}`,
            group: order,
            name: "T3's app",
            terms: [t3.name],
            value: t3.signedIn ? "signed in" : "not signed in",
            about: "It has more room for requests than an account, and works where it is let in.",
            used: uses === "app",
            enter: t3.signedIn ? "open" : "sign in",
            locked,
            change: { kind: "open" as const, run: () => openApp(desk) },
          },
        ]
      : []),
    ...(host.variable === null
      ? []
      : [
          {
            ...PLAIN,
            id: `variable:${name}`,
            group: order,
            name: host.variable,
            value: `set on ${at.label}`,
            about: "",
            used: uses === "variable",
            locked: `It can only be taken away on ${at.label}, where T3 was started with it.`,
            change: { kind: "open" as const, run: nothing },
          },
        ]),
    programRow(desk, order, host.accounts.join(", ") || "nobody is signed in", {
      id: `cli:${name}`,
      used: uses === "account" && someone !== null && host.on,
    }),
    ...host.broken.map((one): Setting => ({
      ...PLAIN,
      id: `broken:${name}:${one}`,
      group: order,
      name: one,
      value: "refused, sign in again there",
      about: `${name} does not take its sign-in any more.`,
      enter: "copy the command",
      change: { kind: "open", run: () => app.copy(forge.token?.command ?? "", "Command") },
    })),
  ];
}

function tokenRow(
  desk: Desk,
  host: string,
  group: string,
  name: string,
  used: boolean,
): ReadonlyArray<Setting> {
  const { app, at, forge, locked } = desk;
  if (forge.token === null) return [];
  const kept = tokenFor(forge, host);
  const now = kept?.now;
  return [
    {
      id: `login:${host}`,
      group,
      name,
      terms: ["secret", host],
      value:
        now === undefined || now.kind === "text"
          ? "none"
          : now.kind === "stored"
            ? "kept"
            : secretWords(app, at.environmentId, now),
      about: `It ${kept ? "counts" : "would count"} before everything else and needs ${forge.token.needs}.`,
      changed: kept !== undefined,
      usual: "",
      away: "take away",
      used,
      locked,
      change: { kind: "open", run: () => askToken(desk, host) },
      reset: () => {
        takeAwayToken(desk, host);
        return SILENT;
      },
    },
  ];
}

const programRow = (
  { app, forge, program, at }: Desk,
  group: string,
  value: string,
  more: Pick<Setting, "id" | "used">,
): Setting => ({
  ...PLAIN,
  ...more,
  group,
  name: program,
  value,
  about: `Accounts come and go with ${forge.token?.command ?? program} on ${at.label}.`,
  enter: "copy the command",
  change: { kind: "open", run: () => app.copy(forge.token?.command ?? program, "Command") },
});

/** The fields of a forge without a program of its own, such as Bitbucket. */
const fieldRows = ({ app, at, live, forge, locked }: Desk): ReadonlyArray<Setting> =>
  forge.logins.map((login): Setting => {
    const { id, label, explanation, example, now } = login;
    const isEmpty = now.kind === "none" || (now.kind === "text" && now.value === "");
    const set = (value: Parameters<Forges["setLogin"]>[2]) =>
      app.act(() => live.setLogin(forge.kind, id, value));
    return {
      id: `login:${id}`,
      group: "Account",
      name: label,
      value: isEmpty
        ? "none"
        : now.kind === "text"
          ? now.value
          : now.kind === "stored"
            ? "kept"
            : secretWords(app, at.environmentId, now),
      about: explanation ?? `${forge.name} has no program of its own, so T3 needs this.`,
      changed: !isEmpty,
      usual: "",
      away: "take away",
      locked,
      change:
        now.kind === "text"
          ? {
              kind: "text",
              text: now.value,
              placeholder: example ?? label,
              set: (text) => set(text.trim() === "" ? null : { value: text.trim() }),
            }
          : {
              kind: "open",
              run: () =>
                askSecret(app, {
                  environmentId: at.environmentId,
                  name: label,
                  takesReference: true,
                  take: (secret) =>
                    app.enter(() => live.setLogin(forge.kind, id, secret), {
                      say: `${label} is kept.`,
                    }),
                }),
            },
      reset: () => {
        confirmed(
          app,
          `Take ${label} of ${forge.name} away?`,
          `T3 cannot use ${forge.name} without it.`,
          "Take it away",
          () => void set(null),
        );
        return SILENT;
      },
    };
  });

function settingsOfForge(desk: Desk): ReadonlyArray<Setting> {
  const { forge, program, at, locked } = desk;
  if (forge.token === null) return fieldRows(desk);
  const { hosts } = forge;
  const listed = new Set(hosts.map(({ host }) => host));
  const more = [
    ...(forge.token.host === null || hosts.length > 0 ? [] : [forge.token.host]),
    ...keptLogins(forge).map(({ id }) => id),
  ].filter((host) => !listed.has(host));
  const group =
    hosts.length === 0 ? "Sign-in" : hosts.length === 1 ? "What counts first" : "Other addresses";
  const other: Setting = {
    ...PLAIN,
    id: "token-new",
    group,
    name: "Token for another address",
    value: "",
    about: `For a ${forge.name} of your own.`,
    enter: "add one",
    locked,
    change: { kind: "open", run: () => askOtherHost(desk) },
  };
  return [
    ...hosts.flatMap((host) => hostRows(desk, host, hosts.length > 1)),
    ...(hosts.length > 0
      ? []
      : [
          programRow(
            desk,
            "Sign-in",
            forge.state === "missing" ? `is not on ${at.label}` : "nobody is signed in",
            { id: "cli" },
          ),
        ]),
    ...[...new Set(more)].flatMap((host) =>
      tokenRow(desk, host, group, `Token for ${host}`, false),
    ),
    other,
  ].map((setting) =>
    setting.id === "cli" && forge.state === "missing"
      ? { ...setting, about: forge.detail ?? `Install ${program} there, or save a token.` }
      : setting,
  );
}

function scopeOf(app: App, at: Host, { kind, name }: Forge): Scope {
  const live = forgesOn(app, at.environmentId);
  const several = connectedHosts(app).length > 1;
  const now = () => live.get().forges.find((forge) => forge.kind === kind);
  return {
    key: `${at.environmentId}:${kind}`,
    name: several ? `${name}, ${at.label}` : name,
    named: false,
    title: () => ({ text: name, where: hostPlace(app, at), always: true }),
    settings: () => {
      const forge = now();
      return forge
        ? settingsOfForge({
            app,
            at,
            live,
            forge,
            locked: live.get().locked,
            program: programOf(forge) ?? name,
          })
        : [];
    },
    counted: () => {
      const forge = now();
      const rules = forge?.hosts.reduce((sum, host) => sum + host.rules.length, 0) ?? 0;
      if (rules > 0) return count(rules, "exception");
      const accounts = forge ? accountsIn(forge) : 0;
      return accounts === 0 ? "" : count(accounts, "account");
    },
    problem: () => {
      const { loading, problem } = live.get();
      return problem ?? (loading ? `Asking ${at.label}.` : null);
    },
  };
}

/** `first` is the row to mark, such as the one that decided whose account it is. */
export function openForge(app: App, at: Host, kind: string, first: string | null = null): void {
  const owner: Owner = {
    key: "forge",
    scopes: () =>
      connectedHosts(app).flatMap((host) =>
        forgesOn(app, host.environmentId)
          .get()
          .forges.map((forge) => scopeOf(app, host, forge)),
      ),
    other: "other",
    title: "Accounts of",
    placeholder: "Another forge",
    gone: "This forge is not there any more.",
  };
  app.push(createSettingsPage(app, `${at.environmentId}:${kind}`, first, owner));
}
