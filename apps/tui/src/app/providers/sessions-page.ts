/** Sessions an agent kept by itself, for one project: a thread can be made of each. */
import type { AgentSession, AgentSessions } from "../../client/areas/acp/types.ts";
import type { Project } from "../../client/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { confirmed } from "../confirm.ts";
import { age, count } from "../format.ts";
import { createList } from "../list.ts";
import type { Action, App, HintEntry, Page } from "../types.ts";
import { projectsOn } from "./in-projects.ts";
import type { Agent } from "./steps.ts";
import { hostPlace } from "../place-name.ts";

const MORE = "more";

interface SessionsPage extends Page {
  readonly session: () => AgentSession | null;
  readonly canRemove: () => boolean;
  readonly remove: () => void;
  readonly refresh: () => void;
  readonly switchProject: () => void;
}

function createSessionsPage(app: App, agent: Agent, start: Project): SessionsPage {
  const { host, info } = agent;
  let project = start;
  let stop = () => {};
  let live: AgentSessions;
  const go = (next: Project) => {
    stop();
    project = next;
    const opened = app.client.agentSessions(host.environmentId, info.id, next.id);
    live = opened;
    const unsubscribe = opened.subscribe(() => app.redraw("data"));
    stop = () => {
      unsubscribe();
      opened.close();
    };
    app.redraw();
  };
  go(start);

  const session = () => live.get().sessions.find(({ id }) => id === list.mark()) ?? null;
  const rowOf = (one: AgentSession): Item => ({
    kind: "row",
    key: one.id,
    icon: one.id === live.get().busy ? icon("working") : one.thread ? icon("done") : null,
    title: one.title,
    tone: one.thread && !one.unfinished ? "quiet" : "normal",
    columns: [
      one.unfinished ? inked("not all of it", "woke") : quiet(one.thread ? "a thread" : ""),
      quiet(one.at === null || one.at === 0 ? "" : age(one.at, app.clock.now())),
    ],
  });
  const take = ({ id, title }: AgentSession) =>
    void app.busy(`Taking over ${title}`, live.take(id)).then((result) => {
      if (result.ok) app.openThread(result.ref);
      else app.fail(result.message);
    });

  const page: SessionsPage = {
    key: `sessions:${host.environmentId}:${info.id}`,
    session,
    canRemove: () => live.get().canRemove,
    remove: () => {
      const now = session();
      if (now)
        confirmed(
          app,
          `Delete “${now.title}” from ${info.name}?`,
          `${info.name} deletes its own copy. Nobody can bring it back.`,
          "Delete it",
          () => void app.act(() => live.remove(now.id), { say: "It is deleted." }),
        );
    },
    refresh: () => void app.act(() => live.refresh(), { busy: `Asking ${info.name}` }),
    switchProject: () =>
      app.open({
        kind: "pick",
        title: `Sessions of ${info.name} for`,
        placeholder: "A project",
        enter: "show",
        rows: (query) =>
          projectsOn(app, agent)
            .filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()))
            .map((each) => ({
              key: each.id,
              title: each.title,
              bold: each.id === project.id,
              run: () => go(each),
            })),
      }),
    title: () => ({
      text: `Sessions of ${info.name}`,
      where: hostPlace(app, host, `${project.title} on ${host.label}`),
      always: true,
    }),
    places: () => ["agent-sessions", "read"],
    marked: () => (session() ? ["agent-session"] : []),
    hints: (): ReadonlyArray<HintEntry> => {
      const now = session();
      return [
        "page.step",
        ...(now || list.mark() === MORE
          ? [
              {
                id: "page.enter",
                label: !now ? "show more" : now.thread && !now.unfinished ? "open" : "take over",
              },
            ]
          : []),
        ...(now && !now.thread && live.get().canRemove ? ["sessions.remove"] : []),
        "sessions.project",
        "page.back",
      ];
    },
    status: () => {
      const { loading, sessions } = live.get();
      return {
        left: loading ? [quiet(`Asking ${info.name}`)] : [],
        right: sessions.length > 0 ? [quiet(count(sessions.length, "session"))] : [],
      };
    },
    ticking: () => live.get().loading || live.get().busy !== null,
    body: (surface, view) => list.body(surface, view),
    foot: () => {
      const now = session();
      const { cannotTake } = live.get();
      if (!now) return [];
      if (now.unfinished)
        return [{ text: "Its thread does not have all messages. Enter brings the rest." }];
      if (now.thread) return [quiet("It is a thread here.")];
      return cannotTake === null
        ? [quiet(`It becomes a thread in ${project.title}, and ${info.name} goes on with it.`)]
        : [inked(cannotTake, "woke")];
    },
    get moves() {
      return list.moves;
    },
    close: () => stop(),
  };
  const list = createList(app, {
    id: page.key,
    items: () => {
      const { problem, sessions, more } = live.get();
      if (problem !== null) return [{ kind: "heading", text: problem }];
      return [
        ...sessions.map(rowOf),
        ...(more
          ? [
              {
                kind: "row" as const,
                key: MORE,
                icon: null,
                title: "Older ones",
                tone: "quiet" as const,
                columns: [],
              },
            ]
          : []),
      ];
    },
    empty: () =>
      live.get().loading
        ? `Asking ${info.name} for its sessions.`
        : `${info.name} kept no session for ${project.title}.`,
    atOnce: () => {
      const now = session();
      return now !== null && (!now.thread || now.unfinished);
    },
    enter: () => {
      const now = session();
      const { cannotTake } = live.get();
      if (list.mark() === MORE) void app.act(() => live.loadMore(), { busy: "Asking for more" });
      else if (now?.thread && !now.unfinished) app.openThread(now.thread);
      else if (now && cannotTake !== null) app.fail(cannotTake);
      else if (now) take(now);
    },
  });
  return page;
}

export function openSessions(app: App, agent: Agent): void {
  const all = projectsOn(app, agent);
  const row = app.target();
  const start = all.find(({ title }) => title === row?.projectTitle) ?? all[0];
  if (start) app.push(createSessionsPage(app, agent, start));
  else app.fail(`${agent.host.label} has no project yet. Sessions belong to one.`);
}

const pageOf = (app: App): SessionsPage | null => {
  const page = app.page();
  return page.places().includes("agent-sessions") ? (page as SessionsPage) : null;
};
const WHERE = ["agent-sessions"];
export const sessionActions: ReadonlyArray<Action> = [
  {
    id: "sessions.project",
    name: "Sessions for another project",
    keys: ["o"],
    asksAtOnce: true,
    where: WHERE,
    on: "agent-session",
    hint: "project",
    help: "for another project",
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.switchProject(),
  },
  {
    id: "sessions.refresh",
    name: "Ask the agent again",
    terms: ["refresh"],
    where: WHERE,
    on: "agent-session",
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.refresh(),
  },
  {
    id: "sessions.remove",
    name: "Delete it from the agent",
    keys: ["x"],
    where: WHERE,
    on: "agent-session",
    hint: "delete",
    help: "delete a session the agent kept",
    danger: true,
    when: (app) => {
      const page = pageOf(app);
      const now = page?.session();
      if (!page || !now) return false;
      if (now.thread) return "A thread goes on with it. Delete the thread instead.";
      return page.canRemove() || "This agent cannot delete a session.";
    },
    run: (app) => pageOf(app)?.remove(),
  },
];
