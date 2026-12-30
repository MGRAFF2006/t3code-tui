/** Another agent beside those of a machine, or a second account of one: which, its name, its folder, then the sign-in. */
import type { AgentKind } from "../../client/areas/agent-settings/types.ts";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Host } from "../../client/types.ts";
import { connectedHosts } from "../machine-list.ts";
import type { App, PickRow } from "../types.ts";
import { askCommand, pickFromRegistry } from "./registry.ts";
import { openAgentSettings } from "./agent-settings.ts";
import { agentsOf, agentSettingsOf, providersOf } from "./known.ts";
import { type Agent, install, signIn } from "./steps.ts";

/**
 * Where a second account of these keeps its own sign-in. Codex makes this folder itself; its config folder it would only
 * take if it was there already. Without one both have the same sign-in (tried with Claude and Codex).
 */
const OWN_FOLDER: Readonly<Record<string, { readonly field: string; readonly path: string }>> = {
  claudeAgent: { field: "config.homePath", path: "~/.claude" },
  codex: { field: "config.shadowHomePath", path: "~/.codex" },
};

/** `Claude 2` → `~/.claude-2`, `Work` → `~/.claude-work`. */
const folderFor = (path: string, name: string, kind: string) => {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  const own = words.replace(new RegExp(`^${kind.toLowerCase()}-?`, "u"), "") || "2";
  return `${path}-${own}`;
};

/** What is due for the new one. Its row can take a moment to come. */
function goOn(app: App, host: Host, id: ProviderInstanceId): void {
  const providers = providersOf(app, host.environmentId);
  const find = () =>
    agentsOf(app).find(
      ({ host: { environmentId }, info }) => environmentId === host.environmentId && info.id === id,
    );
  let over = false;
  // Who went somewhere else meanwhile is not taken away from there.
  const from = app.page();
  const look = () => {
    const agent = find();
    // Until T3 has looked at it, nobody knows whether its program is there.
    if (over || app.page() !== from || !agent || agent.info.state === "quiet") return;
    finish();
    if (agent.info.canInstall) install(app, agent);
    else if (!agent.info.account.signedIn && agent.info.account.canSignIn)
      signIn(app, agent, `${agent.info.name} is added, not signed in. Providers has it.`);
    else openAgentSettings(app, agent);
  };
  const stop = providers.subscribe(look);
  const giveUp = app.clock.later(20_000, () => finish());
  function finish() {
    over = true;
    stop();
    giveUp();
  }
  void providers.refresh(id).then(() => {
    look();
  });
}

function askFolder(
  app: App,
  host: Host,
  id: ProviderInstanceId,
  name: string,
  kind: AgentKind,
  first: Agent,
): void {
  const own = OWN_FOLDER[kind.id];
  if (!own) {
    goOn(app, host, id);
    return;
  }
  let answered = false;
  app.open({
    kind: "ask",
    title: `Folder of ${name}`,
    about: `Without a folder of its own it shares the sign-in of ${first.info.name}. Esc leaves it shared.`,
    text: folderFor(own.path, name, kind.name),
    placeholder: own.path,
    enter: "keep",
    closed: () => {
      if (!answered) goOn(app, host, id);
    },
    run: (typed) => {
      if (typed.trim() === "") return "Write a folder, or Esc to share the sign-in.";
      answered = true;
      const live = agentSettingsOf(app, { host, info: { ...first.info, id } });
      void app
        .act(() => live.set(own.field, typed.trim()), { busy: `Setting up ${name}` })
        .then((ok) => {
          if (ok) goOn(app, host, id);
        });
      return null;
    },
  });
}

function askName(app: App, host: Host, kind: AgentKind, first: Agent | null): void {
  app.open({
    kind: "ask",
    title: `Name of the new ${kind.name}`,
    about: "It stands beside the models in every app.",
    text: kind.suggestedName,
    placeholder: kind.suggestedName,
    enter: "add",
    run: (typed) => {
      const name = typed.trim();
      if (name === "") return "It needs a name.";
      void app
        .busy(`Adding ${name}`, app.client.addAgent(host.environmentId, { kind: kind.id, name }))
        .then((result) => {
          if (!result.ok) {
            app.fail(result.message, () => askName(app, host, kind, first));
            return;
          }
          app.say(`${name} is added.`);
          if (first) askFolder(app, host, result.id, name, kind, first);
          else goOn(app, host, result.id);
        });
      return null;
    },
  });
}

async function askKind(app: App, host: Host): Promise<void> {
  const { environmentId } = host;
  const { locked } = providersOf(app, environmentId).get();
  if (locked !== null) {
    app.fail(locked);
    return;
  }
  const kinds = await app.busy(`Asking ${host.label}`, app.client.agentKinds(host.environmentId));
  if (kinds.length === 0) {
    app.fail(`${host.label} did not say which agents it can take.`);
    return;
  }
  const sameOf = (kind: AgentKind) =>
    agentsOf(app).filter(
      ({ host: { environmentId }, info }) =>
        environmentId === host.environmentId && info.driver === kind.id,
    );
  // T3 lists agents that nobody uses there too. Beside one of those nothing is a second account.
  const firstOf = (kind: AgentKind) =>
    sameOf(kind).find(({ info }) => info.enabled && info.version !== null) ?? null;
  app.open({
    kind: "pick",
    title: "Which agent?",
    placeholder: "Type to filter",
    empty: "No agent is called that.",
    rows: (query) =>
      kinds
        .filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((kind): PickRow => {
          const first = firstOf(kind);
          return {
            key: kind.id,
            title: kind.name,
            note:
              [
                first
                  ? "a second account, there is one already"
                  : sameOf(kind).length > 0
                    ? "it is in the list already, not in use"
                    : null,
                kind.note,
              ]
                .filter(Boolean)
                .join(". ") || undefined,
            run: () => askName(app, host, kind, first),
          };
        })
        .concat(
          [
            {
              key: "registry",
              title: "One from the registry",
              note: "agents of others that speak the Agent Client Protocol",
              run: () => pickFromRegistry(app, host, (id) => goOn(app, host, id)),
            },
            {
              key: "command",
              title: "One by its command",
              note: "it is on that machine already and speaks the same protocol",
              run: () => askCommand(app, host, (id) => goOn(app, host, id)),
            },
          ].filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase())),
        ),
  });
}

export function addAgent(app: App): void {
  const hosts = connectedHosts(app);
  const [only, ...others] = hosts;
  if (!only) return;
  if (others.length === 0) {
    void askKind(app, only);
    return;
  }
  app.open({
    kind: "pick",
    title: "On which machine?",
    placeholder: "Type to filter",
    rows: (query) =>
      hosts
        .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
        .map((host) => ({
          key: host.environmentId,
          title: host.label,
          run: () => void askKind(app, host),
        })),
  });
}
