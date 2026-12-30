/** Agents of others: out of the registry of the Agent Client Protocol, or by the command that starts one. */
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RegistryAgent } from "../../client/areas/acp/types.ts";
import { onceFree } from "../once-free.ts";
import type { Host } from "../../client/types.ts";
import { openQuote, readWords } from "../command-line.ts";
import { confirmed } from "../confirm.ts";
import type { App } from "../types.ts";

type Then = (id: ProviderInstanceId) => void;

function add(app: App, host: Host, agent: RegistryAgent, then: Then): void {
  const { id, name, version, authors, website, description } = agent;
  const by = authors.length === 0 ? "nobody says who made it" : `made by ${authors.join(", ")}`;
  confirmed(
    app,
    `Download ${name} ${version} on ${host.label}?`,
    [
      description,
      `It is a program of others, ${by}${website === null ? "" : `, ${website}`}. It runs there with your rights.`,
    ]
      .filter(Boolean)
      .join("\n"),
    "Download and add it",
    () =>
      void app
        .busy(`Downloading ${name}`, app.client.addRegistryAgent(host.environmentId, id))
        .then((result) => {
          if (!result.ok) {
            app.fail(result.message, () => add(app, host, agent, then));
            return;
          }
          app.say(`${name} is added.`);
          then(result.id);
        }),
  );
}

export async function pickFromRegistry(app: App, host: Host, then: Then): Promise<void> {
  const answer = await app.busy(
    "Asking the registry",
    app.client.registryAgents(host.environmentId, ""),
  );
  if (!answer.ok) {
    app.fail(answer.message, () => void pickFromRegistry(app, host, then));
    return;
  }
  const { agents } = answer;
  app.open({
    kind: "pick",
    title: "Agents in the registry",
    placeholder: "Name, or what it is for",
    empty: "No agent there is called that.",
    long: true,
    total: () => agents.length,
    rows: (query) => {
      const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
      return agents
        .filter(({ name, description, authors }) => {
          const text = `${name} ${description} ${authors.join(" ")}`.toLowerCase();
          return words.every((word) => text.includes(word));
        })
        .map((agent) => ({
          key: agent.id,
          title: agent.name,
          note: agent.description,
          disabled: agent.added ? "is there already" : null,
          run: () => add(app, host, agent, then),
        }));
    },
  });
}

export function askCommand(app: App, host: Host, then: Then): void {
  const askName = (command: string, args: ReadonlyArray<string>) =>
    app.open({
      kind: "ask",
      title: "Name of the agent",
      about: "It stands beside the models in every app.",
      text: command.split(/[\\/]/u).at(-1) ?? "",
      placeholder: "My agent",
      enter: "add",
      run: (typed) => {
        const name = typed.trim();
        if (name === "") return "It needs a name.";
        return app.enter(
          async () => {
            const result = await app.client.addCommandAgent(host.environmentId, {
              name,
              command,
              arguments: args,
            });
            if (result.ok) onceFree(app, () => then(result.id));
            return result;
          },
          { busy: `Adding ${name}`, say: `${name} is added.` },
        );
      },
    });
  app.open({
    kind: "ask",
    title: `Command on ${host.label}`,
    about:
      "It has to speak the Agent Client Protocol. Spaces part the words, quotes keep them together.",
    placeholder: "/usr/local/bin/my-agent --acp",
    enter: "next",
    run: (typed) => {
      const problem = openQuote(typed);
      if (problem !== null) return problem;
      const [command, ...args] = readWords(typed);
      if (command === undefined) return "Write the command that starts it.";
      askName(command, args);
      return null;
    },
  });
}
