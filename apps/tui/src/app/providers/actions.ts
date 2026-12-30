import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { providersOf } from "./known.ts";
import { createProvidersPage, type ProvidersPage } from "./page.ts";
import type { SignInPage } from "./sign-in-page.ts";
import { addAgent } from "./add.ts";
import { openAgentSettings } from "./agent-settings.ts";
import { sessionActions } from "./sessions-page.ts";
import { serviceActions } from "./services.ts";
import { modelActions } from "./model-actions.ts";
import { type Agent, install, setEnabled, signIn, signOut, update } from "./steps.ts";

const pageOf = (app: App): ProvidersPage | null => {
  const page = app.page();
  return page.places().includes("providers") ? (page as ProvidersPage) : null;
};
const agentOf = (app: App): Agent | null => pageOf(app)?.agent() ?? null;
const signInOf = (app: App): SignInPage | null => {
  const page = app.page();
  return page.places().includes("sign-in") ? (page as SignInPage) : null;
};

/** An action for the marked agent. What a machine locks for this client says so everywhere. */
const forAgent = (
  id: string,
  name: string,
  when: (agent: Agent) => boolean | string,
  run: (app: App, agent: Agent) => void,
  more: Partial<Action> = {},
): Action => ({
  id: `provider.${id}`,
  name,
  on: "provider",
  where: ["providers"],
  ...more,
  when: (app) => {
    const agent = agentOf(app);
    if (!agent) return false;
    const possible = when(agent);
    if (possible === false) return false;
    return providersOf(app, agent.host.environmentId).get().locked ?? possible;
  },
  run: (app) => {
    const agent = agentOf(app);
    if (agent) run(app, agent);
  },
});

export const providerActions: ReadonlyArray<Action> = [
  {
    id: "providers.open",
    name: "Providers",
    terms: [
      "agents",
      "accounts",
      "sign in",
      "login",
      "install",
      "claude",
      "codex",
      "cursor",
      "text generators",
      "usage sources",
    ],
    when: (app) => pageOf(app) === null || OPEN_ALREADY,
    run: (app) => app.push(createProvidersPage(app)),
  },
  {
    id: "provider.settings",
    name: "Settings of the agent",
    terms: ["models", "api key", "variables", "folder", "name"],
    on: "provider",
    where: ["providers"],
    when: (app) => agentOf(app) !== null,
    run: (app) => {
      const agent = agentOf(app);
      if (agent) openAgentSettings(app, agent);
    },
  },
  {
    id: "provider.add",
    name: "Add another agent or account",
    terms: ["second account", "provider", "claude", "codex", "opencode", "new agent"],
    when: (app) => app.overview().hosts.some(({ phase }) => phase === "connected"),
    run: addAgent,
  },
  forAgent(
    "sign-in",
    "Sign in",
    ({ info }) => info.account.canSignIn || info.account.help || info.account.line,
    signIn,
    { terms: ["login", "account"] },
  ),
  forAgent("sign-out", "Sign out", ({ info }) => info.account.canSignOut, signOut, {
    terms: ["logout", "account"],
  }),
  forAgent("install", "Install", ({ info }) => info.canInstall, install),
  forAgent(
    "update",
    "Update",
    ({ info }) =>
      info.update !== null &&
      (info.updating ?? (info.update.action !== null || "T3 Code cannot update this one itself.")),
    update,
  ),
  forAgent(
    "update-command",
    "Copy the command that updates it",
    ({ info }) => info.update?.command != null,
    (app, { info }) => app.copy(info.update?.command ?? "", "Command"),
  ),
  forAgent(
    "on",
    "Turn on",
    ({ info }) => !info.enabled,
    (app, agent) => setEnabled(app, agent, true),
  ),
  forAgent(
    "off",
    "Turn off",
    ({ info }) => info.enabled,
    (app, agent) => setEnabled(app, agent, false),
  ),
  forAgent(
    "refresh",
    "Check it again",
    () => true,
    (app, { host, info }) =>
      void app.act(() => providersOf(app, host.environmentId).refresh(info.id), {
        say: `${info.name} was checked.`,
        busy: `Checking ${info.name}`,
      }),
    { terms: ["refresh", "health"] },
  ),
  ...serviceActions((app) => pageOf(app)?.service() ?? null),
  ...modelActions,
  ...sessionActions,
  {
    id: "sign-in.browse",
    name: "Open the page in the browser",
    keys: ["b"],
    where: ["sign-in"],
    on: "sign-in",
    hint: "browser",
    help: "open the page in the browser",
    when: (app) => {
      const step = signInOf(app)?.state().step;
      return step?.kind === "browser" || step?.kind === "code";
    },
    run: (app) => signInOf(app)?.browse(),
  },
];
