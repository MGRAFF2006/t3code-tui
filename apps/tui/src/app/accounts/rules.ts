/** Which account a host, an owner or a repository gets. */
import type { ForgeHost } from "../../client/areas/forges/types.ts";
import type { PickRow } from "../types.ts";
import { type Desk, type Rule, ruleName } from "./desk.ts";
import { accountAt, ownerOf } from "./known.ts";

/** Every account of the host as an answer, the refused ones dim. */
const accountRows = (
  { program }: Desk,
  { accounts, broken }: ForgeHost,
  now: string | null,
  take: (account: string) => void,
): ReadonlyArray<PickRow> => [
  ...accounts.map((name) => ({
    key: name,
    title: name,
    note: name === now ? "now" : undefined,
    bold: name === now,
    run: () => take(name),
  })),
  ...broken.map((name) => ({
    key: name,
    title: name,
    disabled: `refused, sign in again with ${program}`,
    run: () => {},
  })),
];
const filtered = (rows: ReadonlyArray<PickRow>, query: string) =>
  rows.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()));

export function pickAccount(desk: Desk, host: ForgeHost): void {
  const { app, live, forge, program } = desk;
  const set = (account: string | null) =>
    void app.act(() => live.chooseAccount(forge.kind, host.host, account), {
      say: `${host.host}: ${account ?? `as ${program} has it`}.`,
      undo: () => live.chooseAccount(forge.kind, host.host, host.chosen),
    });
  app.open({
    kind: "pick",
    title: `Account for ${host.host}`,
    start: host.chosen ?? "",
    placeholder: "Type to filter",
    enter: "take",
    rows: (query) =>
      filtered(
        [
          {
            key: "",
            title: `as ${program} has it`,
            note: host.active === null ? undefined : `${host.active} now`,
            bold: host.chosen === null,
            run: () => set(null),
          },
          ...accountRows(desk, host, host.chosen, set),
        ],
        query,
      ),
  });
}

export function pickRuleAccount(
  desk: Desk,
  host: ForgeHost,
  rule: Pick<Rule, "kind" | "name">,
): void {
  const { app, live, forge } = desk;
  const before =
    host.rules.find(({ kind, name }) => kind === rule.kind && name === rule.name)?.account ?? null;
  // For a new one that is whoever does it today.
  const today =
    before ??
    host.rules.find(
      ({ kind, name }) =>
        rule.kind === "repository" &&
        kind === "owner" &&
        name.toLowerCase() === ownerOf(rule.name).toLowerCase(),
    )?.account ??
    accountAt(host);
  app.open({
    kind: "pick",
    title: `Account for ${ruleName(rule)}`,
    start: today ?? undefined,
    placeholder: "Type to filter",
    enter: "take",
    rows: (query) =>
      filtered(
        accountRows(desk, host, today, (account) => {
          void app.act(() => live.setRule(forge.kind, host.host, rule, account), {
            say: `${ruleName(rule)}: ${account}.`,
            undo: () => live.setRule(forge.kind, host.host, rule, before),
          });
        }),
        query,
      ),
  });
}

export function addRule(desk: Desk, host: ForgeHost): void {
  const next = (kind: Rule["kind"], name: string) => () =>
    pickRuleAccount(desk, host, { kind, name });
  const ruleOf = (kind: Rule["kind"], name: string) =>
    host.rules.find((rule) => rule.kind === kind && rule.name.toLowerCase() === name.toLowerCase());
  const nowAs = (repository: string) => {
    const account = ruleOf("owner", ownerOf(repository))?.account ?? accountAt(host);
    return account === null ? undefined : `now as ${account}`;
  };
  desk.app.open({
    kind: "pick",
    title: "What is the exception for?",
    placeholder: "An owner, or owner/name",
    enter: "next",
    rows: (query) => {
      const typed = query.trim();
      const known = filtered(
        [
          ...host.owners.map((name) => ({
            key: `owner:${name}`,
            title: name,
            note: "all of it",
            run: next("owner", name),
          })),
          ...host.repositories.map((name) => ({
            key: `repository:${name}`,
            title: name,
            note: nowAs(name),
            run: next("repository", name),
          })),
        ],
        typed,
      );
      if (typed === "" || /\s/u.test(typed) || known.some(({ title }) => title === typed))
        return known;
      const kind = typed.includes("/") ? "repository" : "owner";
      return [
        ...known,
        {
          key: "typed",
          title: typed,
          note: kind === "owner" ? "all of it" : "this repository",
          run: next(kind, typed),
        },
      ];
    },
  });
}
