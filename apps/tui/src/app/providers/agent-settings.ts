/** The settings of one agent of a machine, as rows of the settings page. */
import type { AgentField, AgentVariable } from "../../client/areas/agent-settings/types.ts";
import type { Result } from "../../client/types.ts";
import { connectedHosts } from "../machine-list.ts";
import { openQuote, readWords, writeWords } from "../command-line.ts";
import { createSettingsPage } from "../preferences/page.ts";
import type { Change, Owner, Refused, Scope, Setting } from "../preferences/types.ts";
import { confirmed, SILENT } from "../confirm.ts";
import { askSecret, secretWords } from "../secrets/ask.ts";
import { count } from "../format.ts";
import type { App } from "../types.ts";
import { inProjectsWords, openInProjects } from "./in-projects.ts";
import { openModels } from "./models-page.ts";
import { agentKey, agentSettingsOf, agentsOf, forgetAgent, providersOf } from "./known.ts";
import { type Agent, setEnabled, signIn, signOut } from "./steps.ts";
import { openSessions } from "./sessions-page.ts";
import { openVariable, removeVariable } from "./variable.ts";
import { hostPlace } from "../place-name.ts";

const MAIN: ReadonlySet<string> = new Set(["displayName", "usageAccess"]);
const FOLD = "Program, folders and variables";
const NEXT_TURN = "It counts from the next turn";
/** A change that can be taken back. What was said by then is not said again. */
const change = async (app: App, work: () => Promise<Result>, back: () => Promise<Result>) =>
  (await app.act(work, { undo: back })) && NEXT_TURN;
/** The same for what was typed: a refusal stays in the line. */
const changeTyped = async (
  app: App,
  work: () => Promise<Result>,
  back: () => Promise<Result>,
  words = NEXT_TURN,
): Promise<string | Refused> => {
  const refused = await app.enter(work, { undo: back });
  return refused === null ? words : { refused };
};

export function settingsOfAgent(app: App, agent: Agent): ReadonlyArray<Setting> {
  const { host, info } = agent;
  const { environmentId } = host;
  const live = agentSettingsOf(app, agent);
  const state = live.get();
  const { locked } = state;
  const plan = info.headline.split(" · ").slice(1).join(" · ");
  const { account } = info;
  const canTurn = providersOf(app, environmentId).get().locked;

  const secretRow = (
    field: AgentField & { readonly kind: { readonly type: "secret" } },
  ): Setting => {
    const { now, takesReference } = field.kind;
    const name = field.label;
    return {
      id: field.id,
      group: "Account",
      name,
      terms: ["secret", "key", "token"],
      value: secretWords(app, environmentId, now),
      about: [now.kind === "reference" ? now.reference : null, field.explanation]
        .filter(Boolean)
        .join("  "),
      changed: now.kind !== "none",
      usual: "none",
      locked: locked ?? field.locked,
      change: {
        kind: "open",
        run: () =>
          askSecret(app, {
            environmentId,
            name,
            takesReference,
            take: (secret) =>
              app.enter(() => live.setSecret(field.id, secret), {
                say: `${name} is kept. ${NEXT_TURN}.`,
              }),
          }),
      },
      reset: () => {
        confirmed(
          app,
          `Remove the ${name} of ${state.name}?`,
          "Nobody can bring it back. It would have to be typed again.",
          "Remove it",
          () => void app.act(() => live.setSecret(field.id, null), { say: `${name} is removed.` }),
        );
        return SILENT;
      },
    };
  };
  const fieldRow = (field: AgentField): Setting => {
    const { id, kind, label } = field;
    if (kind.type === "secret") return secretRow({ ...field, kind });
    const isName = id === "displayName";
    const isMain = MAIN.has(id);
    const { value } = kind;
    const usual = field.usual ?? "";
    const put = async (next: string | boolean) =>
      (await change(
        app,
        () => live.set(id, next),
        () => live.set(id, value),
      )) && (isMain ? "^Z undoes" : NEXT_TURN);
    const words = (one: string | boolean) => {
      if (kind.type === "switch") return one === true ? "on" : "off";
      if (kind.type === "choice")
        return kind.choices.find((choice) => choice.value === one)?.label ?? String(one);
      return one === "" ? (field.example ?? "none") : String(one);
    };
    const how: Change =
      kind.type === "switch"
        ? { kind: "flip", to: words(!kind.value), set: () => put(!kind.value) }
        : kind.type === "choice"
          ? {
              kind: "choose",
              choices: () =>
                kind.choices.map((choice) => ({
                  label: choice.label,
                  on: choice.value === kind.value,
                  set: () => put(choice.value),
                })),
            }
          : {
              kind: "text",
              text: kind.value,
              placeholder: field.example ?? label,
              set: (text) =>
                text.trim() === kind.value
                  ? null
                  : changeTyped(
                      app,
                      () => live.set(id, text.trim()),
                      () => live.set(id, value),
                      isMain ? "^Z undoes" : NEXT_TURN,
                    ),
            };
    return {
      id,
      group: isMain ? "Account" : FOLD,
      folded: !isMain,
      name: label,
      value: words(value),
      about: field.explanation ?? (isName ? "What it is called in every app." : ""),
      changed: value !== usual,
      usual: words(usual),
      locked: locked ?? field.locked,
      change: how,
      reset: () => put(usual),
    };
  };
  const variableRow = (variable: AgentVariable): Setting => {
    const { name, secret, value, now } = variable;
    return {
      id: `variable:${name}`,
      group: FOLD,
      folded: true,
      name,
      terms: ["variable", "environment"],
      value: secret ? secretWords(app, environmentId, now) : value === "" ? "empty" : value,
      about: `${now.kind === "reference" ? `${now.reference}  ` : ""}A variable for this agent alone.`,
      changed: true,
      usual: "not there",
      locked,
      change: { kind: "open", run: () => openVariable(app, agent, live, variable) },
      reset: () => {
        removeVariable(app, live, variable);
        return SILENT;
      },
    };
  };

  const [names, secrets, others] = [
    state.fields.filter(({ id }) => MAIN.has(id)),
    state.fields.filter(({ kind }) => kind.type === "secret"),
    state.fields.filter(({ id, kind }) => !MAIN.has(id) && kind.type !== "secret"),
  ];
  const favorites = state.models.filter(({ favorite }) => favorite).length;
  const hidden = state.models.filter((model) => model.hidden).length;
  const args = state.arguments;
  return [
    {
      id: "account",
      group: "Account",
      name: "Signed in as",
      terms: ["login", "sign out", "account"],
      value: account.signedIn
        ? [info.email, plan].filter(Boolean).join(", ") || "signed in"
        : account.known
          ? "not signed in"
          : "T3 cannot tell",
      about: account.signedIn ? "" : account.line,
      enter: account.signedIn && account.canSignOut ? "sign out" : "sign in",
      changed: false,
      usual: "",
      locked:
        locked ?? (account.canSignOut || account.canSignIn ? null : (account.help ?? account.line)),
      change: {
        kind: "open",
        run: () => (account.signedIn && account.canSignOut ? signOut : signIn)(app, agent),
      },
      reset: () => {},
    },
    ...secrets.map(fieldRow),
    ...names.map(fieldRow),
    {
      id: "enabled",
      group: "Account",
      name: "Turned on",
      value: info.enabled ? "yes" : "no",
      about: "Off, no new thread can use it. Its settings stay.",
      changed: !info.enabled,
      usual: "yes",
      locked: canTurn,
      change: {
        kind: "open",
        atOnce: true,
        run: () => setEnabled(app, agent, !info.enabled),
      },
      reset: () => {
        setEnabled(app, agent, true);
        return SILENT;
      },
    },
    {
      id: "projects",
      group: "Account",
      name: "In projects",
      terms: ["project", "off", "only"],
      value: inProjectsWords(live),
      about: "One project can have it on or off by itself.",
      changed: state.inProjects.length > 0,
      usual: "as here",
      locked,
      change: { kind: "open", run: () => openInProjects(app, agent, live) },
      reset: async () => {
        const before = live.get().inProjects;
        const all = (put: (one: (typeof before)[number]) => Promise<Result>) => async () => {
          for (const one of before) {
            const result = await put(one);
            if (!result.ok) return result;
          }
          return { ok: true } as const;
        };
        return app.act(
          all(({ projectId }) => live.setInProject(projectId, null)),
          { undo: all(({ projectId, on }) => live.setInProject(projectId, on)) },
        );
      },
    },
    ...(info.keepsSessions
      ? [
          {
            id: "sessions",
            group: "Account",
            name: "Its own sessions",
            terms: ["history", "import", "resume"],
            value: "",
            about: "What it did outside of T3. A thread can be made of each.",
            changed: false,
            usual: "",
            change: { kind: "open" as const, run: () => openSessions(app, agent) },
            reset: () => {},
          },
        ]
      : []),
    {
      id: "models",
      group: "Models",
      name: "Offered",
      terms: ["models", "favourite", "hide"],
      value: [
        String(state.models.length - hidden),
        ...(favorites > 0 ? [`${favorites} of them a favourite`] : []),
        ...(hidden > 0 ? [`${hidden} hidden`] : []),
      ].join(", "),
      about: "Favourites, their order, hidden ones, and models of your own.",
      changed: false,
      usual: "",
      change: { kind: "open", run: () => openModels(app, agent) },
      reset: () => {},
    },
    ...others.map(fieldRow),
    ...(args === null
      ? []
      : [
          {
            id: "arguments",
            group: FOLD,
            folded: true,
            name: "Arguments",
            value: args.length === 0 ? "none" : writeWords(args),
            about: "What stands behind the program. Spaces part them, quotes keep them together.",
            changed: args.length > 0,
            usual: "none",
            locked,
            change: {
              kind: "text" as const,
              text: writeWords(args),
              placeholder: "--flag 'two words'",
              set: (text: string) => {
                const problem = openQuote(text);
                if (problem !== null) return problem;
                const next = readWords(text);
                return writeWords(next) === writeWords(args)
                  ? null
                  : changeTyped(
                      app,
                      () => live.setArguments(next),
                      () => live.setArguments(args),
                    );
              },
            },
            reset: () =>
              change(
                app,
                () => live.setArguments([]),
                () => live.setArguments(args),
              ),
          },
        ]),
    ...state.variables.map(variableRow),
    {
      id: "variable-new",
      group: FOLD,
      folded: true,
      name: "Add variable",
      terms: ["environment"],
      value: "",
      about: `${count(state.variables.length, "variable")} so far. The program gets them when it starts.`,
      changed: false,
      usual: "",
      locked,
      change: { kind: "open", run: () => openVariable(app, agent, live, null) },
      reset: () => {},
    },
    ...(state.removal === null
      ? []
      : [
          {
            id: "remove",
            group: "",
            acts: true,
            name: state.removal.onlyResets ? `Set ${state.name} back` : `Remove ${state.name}`,
            value: "",
            about: state.removal.consequence,
            changed: false,
            usual: "",
            locked,
            change: {
              kind: "open" as const,
              run: () => {
                const { removal, name } = live.get();
                if (removal === null) return;
                const { onlyResets } = removal;
                confirmed(
                  app,
                  removal.question,
                  removal.consequence,
                  onlyResets ? "Set it back" : "Remove it",
                  () => {
                    const page = app.page();
                    void app
                      .busy(onlyResets ? `Setting ${name} back` : `Removing ${name}`, live.remove())
                      .then((done) => {
                        if (!done.ok) return app.fail(done.message);
                        const said = onlyResets
                          ? `${name} is as it was at first.`
                          : `${name} is removed.`;
                        // Where something is left has to stay until it was read.
                        if (done.note === null) app.say(said);
                        else app.fail(`${said} ${done.note}`);
                        if (onlyResets) return;
                        forgetAgent(app, agent);
                        app.leave(page);
                      });
                  },
                );
              },
            },
            reset: () => {},
          },
        ]),
  ];
}

function scopeOf(app: App, agent: Agent): Scope {
  const { host, info } = agent;
  const several = connectedHosts(app).length > 1;
  const now = () => agentsOf(app).find((each) => agentKey(each) === agentKey(agent)) ?? agent;
  return {
    key: agentKey(agent),
    name: several ? `${info.name}, ${host.label}` : info.name,
    note: [
      ...(info.name === info.program ? [] : [info.program]),
      ...(several ? [] : [host.label]),
    ].join(", "),
    named: false,
    title: () => {
      const { name, program } = now().info;
      return {
        text: name,
        where: hostPlace(app, host, name === program ? host.label : `${program}, ${host.label}`),
        always: true,
      };
    },
    settings: () => settingsOfAgent(app, now()),
    problem: () => {
      const { loading, problem } = agentSettingsOf(app, agent).get();
      return problem ?? (loading ? `Asking ${host.label}.` : null);
    },
  };
}

export function openAgentSettings(app: App, agent: Agent, first: string | null = null): void {
  const owner: Owner = {
    key: "agent-settings",
    scopes: () => agentsOf(app).map((each) => scopeOf(app, each)),
    other: "other agent",
    title: "Settings of",
    placeholder: "Another agent",
    gone: "This agent is not on that machine any more.",
  };
  app.push(createSettingsPage(app, agentKey(agent), first, owner));
}
