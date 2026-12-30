import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { approvalActions } from "./approvals-actions.ts";
import { openTools, type ToolsPage } from "./page.ts";

const WHERE = ["tools"];
const pageOf = (app: App): ToolsPage | null => {
  const page = app.page();
  return page.places().includes("tools") ? (page as ToolsPage) : null;
};
const run = (work: (page: ToolsPage) => void) => (app: App) => {
  const page = pageOf(app);
  if (page) work(page);
};
/** The marked row, a server or a skill. */
const forBoth = (action: Omit<Action, "on">): ReadonlyArray<Action> => [
  { ...action, on: "tool-server" },
  { ...action, id: `${action.id}.skill`, keys: [], on: "tool-skill" },
];
const one = (page: ToolsPage) => page.server() ?? page.skill();

export const toolActions: ReadonlyArray<Action> = [
  {
    id: "tools.open",
    name: "Tools",
    terms: ["mcp", "servers", "skills", "integrations", "plugins"],
    when: (app) => {
      if (pageOf(app) !== null) return OPEN_ALREADY;
      return app.overview().hosts.some(({ phase }) => phase === "connected");
    },
    run: openTools,
  },
  ...forBoth({
    id: "tools.turn",
    name: (app) => {
      const page = pageOf(app);
      return page && one(page)?.on === false ? "Turn it on" : "Turn it off";
    },
    keys: ["v"],
    where: WHERE,
    hint: "off",
    help: "turn a server or skill off or on",
    when: (app) => {
      const page = pageOf(app);
      if (!page || !one(page)) return false;
      const server = page.server();
      return page.locked() ?? (server === null || server.can.turn || (server.note ?? false));
    },
    run: run((page) => page.turn()),
  }),
  {
    id: "tools.signOut",
    name: "Sign out",
    terms: ["logout"],
    where: WHERE,
    on: "tool-server",
    when: (app) => pageOf(app)?.server()?.signedIn === true,
    run: run((page) => page.signOut()),
  },
  {
    id: "tools.toMachine",
    name: (app) => `Change it on ${pageOf(app)?.toolsOf().host.label ?? "the machine"}`,
    where: WHERE,
    on: "tool-server",
    when: (app) => {
      const page = pageOf(app);
      return page?.toolsOf().project != null && page.server()?.from === "machine";
    },
    run: run((page) => page.toMachine()),
  },
  {
    id: "tools.refresh",
    name: "Check again",
    terms: ["refresh", "reload"],
    where: WHERE,
    on: "tools",
    when: (app) => pageOf(app) !== null,
    run: run((page) => page.refresh()),
  },
  {
    id: "tools.place",
    name: "Tools of something else",
    terms: ["project", "machine"],
    keys: ["o"],
    asksAtOnce: true,
    where: WHERE,
    on: "tools",
    hint: "project",
    help: "the tools of a project or another machine",
    when: (app) => pageOf(app) !== null,
    run: run((page) => page.switchPlace()),
  },
  {
    id: "tools.remove",
    name: (app) => {
      const page = pageOf(app);
      return page && one(page)?.switchedHere
        ? `As ${page.toolsOf().host.label} has it`
        : "Remove it";
    },
    keys: ["x"],
    where: WHERE,
    on: "tool-server",
    hint: "remove",
    help: "remove a server, or do as the machine does",
    danger: true,
    when: (app) => {
      const page = pageOf(app);
      const now = page && one(page);
      if (!page || !now) return false;
      if (now.switchedHere) return page.locked() ?? true;
      const server = page.server();
      if (!server) return "Skills are found by T3 and not kept by it. v turns one off.";
      if (server.from === "agent")
        return `It belongs to ${server.agents.join(" and ")}. v keeps it out of threads of T3.`;
      if (server.can.remove) return true;
      return page.toolsOf().project ? "It belongs to the machine. v turns it off here." : false;
    },
    run: run((page) => page.takeAway()),
  },
  ...approvalActions,
];
