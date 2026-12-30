import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { ServerForm, ToolArea, ToolServer, ToolsState } from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This server is not there any more.";
const EMPTY: ServerForm = {
  name: "",
  kind: "command",
  command: "",
  arguments: [],
  url: "",
  values: [],
  everySession: false,
  client: null,
};

const row = (from: ToolServer["from"], name: string, rest: Partial<ToolServer>): ToolServer => ({
  id: `${from}:${name}`,
  name,
  from,
  kind: "address",
  where: `https://mcp.${name}.example/mcp`,
  on: true,
  switchedHere: false,
  onMachine: true,
  state: "ready",
  note: null,
  signedIn: false,
  agents: [],
  can: { turn: true, edit: true, remove: true, signIn: false, share: false },
  ...rest,
});
const agents = { turn: true, edit: false, remove: false, signIn: false, share: true };

const start = (project: boolean): ToolsState => ({
  loading: false,
  problem: null,
  servers: [
    ...(project
      ? [
          row("project", "bouts", {
            kind: "command",
            where: "node tools/bouts-mcp.js",
            state: "untried",
            note: "Runs on this machine. Whether it starts shows when an agent needs it.",
          }),
        ]
      : []),
    row("machine", "docs", { note: "Needs no sign-in. Every agent gets it." }),
    row("machine", "linear", {
      state: "needs sign-in",
      note: "It wants a sign-in before agents can use it.",
      can: { turn: true, edit: true, remove: true, signIn: true, share: false },
    }),
    row("machine", "sqlite", {
      kind: "command",
      where: "uvx mcp-server-sqlite --db /home/mathis/bouts.db",
      state: "failed",
      note: "Codex could not start it.",
    }),
    ...(project
      ? []
      : [
          row("agent", "GitHub", { agents: ["Claude", "Codex"], can: agents }),
          row("agent", "old-search", {
            agents: ["Claude"],
            where: "",
            note: "It speaks an old protocol (SSE), so T3 cannot give it to other agents.",
            can: { ...agents, share: false },
          }),
        ]),
  ].map((server) =>
    project && server.from === "machine"
      ? { ...server, can: { ...server.can, edit: false, remove: false } }
      : server,
  ),
  skills: [
    {
      name: "competition-rules",
      description: "The rules of the federation, with every change since 2024.",
      agents: ["Claude", "Codex"],
      on: true,
      switchedHere: false,
    },
    {
      name: "release-notes",
      description: null,
      agents: ["Claude"],
      on: false,
      switchedHere: project,
    },
  ],
  approvals: [
    {
      id: "approval-1",
      tool: "create_threads",
      title: "Create T3 threads",
      agent: "Codex",
      projectTitle: "scoreboard",
    },
    {
      id: "approval-2",
      tool: "preview_open",
      title: "Open a page in the preview browser",
      agent: "Codex",
      projectTitle: "scoreboard",
    },
  ],
  serversLocked: null,
  locked: null,
});

/** One server for each way it can stand, two skills and two tools that never ask again. */
export function fakeTools(simulation: Simulation): ToolArea {
  const pages = new Map<string, Source<ToolsState>>();
  const forms = new Map<string, ServerForm>();
  return {
    tools: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId ?? ""}`;
      const state = pages.get(key) ?? createSignal(start(projectId !== undefined));
      pages.set(key, state);
      const find = (id: string) => state.get().servers.find((server) => server.id === id);
      const put = (servers: ReadonlyArray<ToolServer>) => state.set({ ...state.get(), servers });
      const change = (action: string, id: string, work: (server: ToolServer) => ToolServer) =>
        simulation.act(`tools.${action}`, environmentId, (): Result => {
          const server = find(id);
          if (!server) return fail(GONE);
          const next = work(server);
          put(state.get().servers.map((other) => (other === server ? next : other)));
          return ok;
        });
      const formOf = (server: ToolServer): ServerForm => {
        const [command = "", ...rest] = server.where.split(" ");
        return (
          forms.get(`${key}:${server.id}`) ?? {
            ...EMPTY,
            name: server.name.toLowerCase(),
            kind: server.kind,
            ...(server.kind === "command" ? { command, arguments: rest } : { url: server.where }),
            values:
              server.name === "docs"
                ? [{ name: "Authorization", value: "", secret: true, saved: "Authorization" }]
                : [],
          }
        );
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        turnServer: (id, on) =>
          change("turnServer", id, (server) => ({
            ...server,
            on,
            switchedHere: projectId !== undefined && server.from === "machine",
            onMachine: projectId === undefined ? on : server.onMachine,
            state: on ? "ready" : "off",
            note: on ? null : "Turned off in settings.",
          })),
        turnSkill: (name, on) =>
          simulation.act("tools.turnSkill", environmentId, () => {
            state.set({
              ...state.get(),
              skills: state
                .get()
                .skills.map((skill) =>
                  skill.name === name
                    ? { ...skill, on, switchedHere: projectId !== undefined }
                    : skill,
                ),
            });
            return ok;
          }),
        followMachine: (what, name) =>
          simulation.act("tools.followMachine", environmentId, () => {
            const now = state.get();
            state.set(
              what === "server"
                ? {
                    ...now,
                    servers: now.servers.map((server) =>
                      server.name === name
                        ? { ...server, on: true, switchedHere: false, state: "ready", note: null }
                        : server,
                    ),
                  }
                : {
                    ...now,
                    skills: now.skills.map((skill) =>
                      skill.name === name ? { ...skill, on: true, switchedHere: false } : skill,
                    ),
                  },
            );
            return ok;
          }),
        form: (id) =>
          simulation.act("tools.form", environmentId, () => {
            const server = id === null ? null : find(id);
            return server === undefined
              ? fail(GONE)
              : { ok: true as const, form: server === null ? EMPTY : formOf(server) };
          }),
        save: (id, form) =>
          simulation.act("tools.save", environmentId, () => {
            const server = id === null ? undefined : find(id);
            if (id !== null && !server) return fail(GONE);
            if (!/^[a-z][a-z0-9_-]*$/u.test(form.name.trim()))
              return fail("Use lowercase letters, digits, - and _, starting with a letter.");
            if (form.kind === "command" && form.command.trim() === "")
              return fail("Enter the command that starts the server.");
            if (form.kind === "address" && !URL.canParse(form.url))
              return fail("Enter an http:// or https:// URL.");
            const from = projectId === undefined ? "machine" : "project";
            const edited = server && server.from !== "agent" ? server : undefined;
            const next = row(edited?.from ?? from, form.name.trim(), {
              kind: form.kind,
              where:
                form.kind === "command" ? [form.command, ...form.arguments].join(" ") : form.url,
            });
            const others = state.get().servers.filter((other) => other !== edited);
            if (others.some((other) => other.id === next.id))
              return fail("T3 Code already has a server with this name.");
            // No secret is kept, not even here.
            forms.set(`${key}:${next.id}`, {
              ...form,
              values: form.values.map((value) =>
                value.secret ? { ...value, value: "", saved: value.name } : value,
              ),
              client: form.client && { ...form.client, secret: "", secretSaved: true },
            });
            put([...others, next]);
            return ok;
          }),
        remove: (id) =>
          simulation.act("tools.remove", environmentId, () => {
            if (!find(id)?.can.remove) return fail("Remove it on the page of the machine.");
            put(state.get().servers.filter((server) => server.id !== id));
            return ok;
          }),
        signIn: (id) =>
          simulation.act("tools.signIn", environmentId, () =>
            find(id)?.can.signIn
              ? { ok: true as const, url: "https://linear.example/oauth/authorize?state=fake" }
              : fail("There is no sign-in for this server."),
          ),
        finishSignIn: async (id, address) =>
          URL.canParse(address.trim())
            ? change("finishSignIn", id, (server) => ({
                ...server,
                state: "ready",
                note: null,
                signedIn: true,
                can: { ...server.can, signIn: false },
              }))
            : fail("Paste the whole address the browser ended at. It starts with http."),
        signOut: (id) =>
          change("signOut", id, (server) => ({
            ...server,
            state: "needs sign-in",
            note: "It wants a sign-in before agents can use it.",
            signedIn: false,
            can: { ...server.can, signIn: true },
          })),
        forgetApproval: (id) =>
          simulation.act("tools.forgetApproval", environmentId, () => {
            const { approvals } = state.get();
            if (!approvals.some((approval) => approval.id === id))
              return fail("This approval is not there any more.");
            state.set({
              ...state.get(),
              approvals: approvals.filter((approval) => approval.id !== id),
            });
            return ok;
          }),
        refresh: () => {},
        close: () => {},
      };
    },
  };
}
