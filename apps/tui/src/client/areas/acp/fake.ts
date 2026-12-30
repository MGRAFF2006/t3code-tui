import { ThreadId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { FakeRoster } from "../providers/fake.ts";
import type { AcpArea, AgentSessionsState, RegistryAgent } from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This session is not there any more.";
const AGENTS: ReadonlyArray<RegistryAgent> = [
  {
    id: "night-owl",
    name: "Night Owl",
    version: "1.4.0",
    description: "Works through long lists of small tasks.",
    authors: ["Owl Labs"],
    website: "https://owl.example",
    added: false,
  },
  {
    id: "paper-crane",
    name: "Paper Crane",
    version: "0.9.2",
    description: "Reads and writes scientific documents.",
    authors: ["Somebody"],
    website: null,
    added: false,
  },
];

/** Two agents to find, and three sessions: one free, one that became a thread, and one that stopped half way. */
export function fakeAcp(
  simulation: Simulation,
  roster: FakeRoster,
  now: number,
  thread: () => ThreadId,
): AcpArea {
  const added = new Map<string, Set<string>>();
  const lists = new Map<string, Source<AgentSessionsState>>();
  let count = 0;
  const addedOn = (environmentId: EnvironmentId) => {
    const known = added.get(environmentId) ?? new Set<string>();
    added.set(environmentId, known);
    return known;
  };
  const add = (environmentId: EnvironmentId, name: string) => {
    count += 1;
    const id = ProviderInstanceId.make(`acpRegistry_${count}`);
    roster.add(environmentId, "acpRegistry", id, name);
    return { ok: true as const, id };
  };
  return {
    registryAgents: (environmentId, query) =>
      simulation.act("acp.search", environmentId, () => ({
        ok: true as const,
        agents: AGENTS.filter(({ name, description }) =>
          `${name} ${description}`.toLowerCase().includes(query.trim().toLowerCase()),
        ).map((agent) => ({ ...agent, added: addedOn(environmentId).has(agent.id) })),
      })),
    addRegistryAgent: (environmentId, agentId) =>
      simulation.act("acp.add", environmentId, () => {
        const agent = AGENTS.find(({ id }) => id === agentId);
        if (!agent) return fail("The registry does not have this agent any more.");
        addedOn(environmentId).add(agentId);
        return add(environmentId, agent.name);
      }),
    addCommandAgent: (environmentId, { name, command }) =>
      simulation.act("acp.addCommand", environmentId, () => {
        if (name.trim() === "") return fail("Enter a name.");
        if (command.trim() === "") return fail("Enter the command that starts the agent.");
        return add(environmentId, name.trim());
      }),
    agentSessions: (environmentId, id, projectId: ProjectId) => {
      const key = `${environmentId}:${id}:${projectId}`;
      const own = (name: string, hours: number) => ({
        id: name,
        title: name,
        at: now - hours * 3_600_000,
        thread: null,
        unfinished: false,
      });
      const state =
        lists.get(key) ??
        createSignal<AgentSessionsState>({
          loading: false,
          problem: null,
          sessions: [
            own("Plan the club championship", 3),
            {
              ...own("Rename the mats", 30),
              thread: { environmentId, threadId: thread() },
            },
            {
              ...own("Count the points again", 50),
              thread: { environmentId, threadId: thread() },
              unfinished: true,
            },
          ],
          more: true,
          cannotTake: null,
          canRemove: true,
          busy: null,
        });
      lists.set(key, state);
      const set = (next: Partial<AgentSessionsState>) => {
        state.set({ ...state.get(), ...next });
        return ok;
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: () => simulation.act("acp.sessions", environmentId, () => ok),
        loadMore: () =>
          simulation.act("acp.sessions", environmentId, () =>
            set({
              sessions: [...state.get().sessions, own("The very first one", 900)],
              more: false,
            }),
          ),
        take: (sessionId) =>
          simulation.act("acp.take", environmentId, () => {
            const { sessions } = state.get();
            if (!sessions.some((one) => one.id === sessionId)) return fail(GONE);
            const ref = { environmentId, threadId: thread() };
            set({
              sessions: sessions.map((one) =>
                one.id === sessionId ? { ...one, thread: ref, unfinished: false } : one,
              ),
            });
            return { ok: true as const, ref };
          }),
        remove: (sessionId) =>
          simulation.act("acp.remove", environmentId, () => {
            const { sessions } = state.get();
            const one = sessions.find((each) => each.id === sessionId);
            if (!one) return fail(GONE);
            if (one.thread !== null)
              return fail("A thread goes on with this session. Delete the thread instead.");
            return set({ sessions: sessions.filter((each) => each !== one) });
          }),
        close: () => {},
      };
    },
  };
}
