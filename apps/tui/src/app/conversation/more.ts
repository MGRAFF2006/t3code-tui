/** Commands of the conversation without a key of their own, for `m` and Ctrl+K. */
import { whenBack } from "./came-late.ts";
import { fromText, join, ofPiece } from "../../ui/editor/document.ts";
import { icon } from "../../ui/icons.ts";
import { needing } from "../rights.ts";
import type { AgentRow } from "../../client/areas/agents/types.ts";
import type { App, PickRow } from "../types.ts";
import { pickFile } from "./attach-file.ts";
import { deskOf, type Conversation, type Desk } from "./types.ts";
import { SIDE_CHAT_WAITS } from "./commands.ts";
import { openGoal } from "./goal.ts";
import { attachOutput, hasTerminals } from "./terminal-output.ts";
import { AGENT_SYMBOL } from "./blocks.ts";
import { count, running } from "../format.ts";

const itemOf = (app: App) =>
  deskOf(app)?.where() === "read" ? (app.page() as Conversation).markedItem() : null;
const READ = ["conversation:read"];

/** The queued message under the bar and its place among those that wait. */
function queued(app: App) {
  const desk = deskOf(app);
  const item = itemOf(app);
  if (!desk || item?.kind !== "entry" || item.entry.kind !== "queued") return null;
  const all = desk.handle.get().entries.filter((entry) => entry.kind === "queued");
  return { desk, all, at: all.findIndex(({ key }) => key === item.key), key: item.key };
}
function move(app: App, by: 1 | -1) {
  const found = queued(app);
  if (!found) return;
  const { desk, all, at, key } = found;
  const before = by < 0 ? all[at - 1]?.key : (all[at + 2]?.key ?? null);
  if (before === undefined) return;
  // The bar goes along, also when it only stood on the last row.
  desk.reader.mark(key);
  void app.act(() => desk.handle.moveQueued(key, before));
}

/** What somebody said, as text to answer to. */
function quotable(app: App): string | null {
  const item = itemOf(app);
  return item?.kind === "entry" && item.entry.kind === "message" && item.entry.text.trim() !== ""
    ? item.entry.text.trim()
    : null;
}
const QUOTED = 28;
/** What a tool brought back, with everything it said. */
const marksCall = (app: App) => {
  const item = itemOf(app);
  return item?.kind === "entry" && item.entry.kind === "tool" && item.entry.more
    ? item.entry
    : null;
};
async function quoteCall(app: App): Promise<void> {
  const entry = marksCall(app);
  const desk = deskOf(app);
  if (!entry || !desk) return;
  const { isHere, isSameBox } = whenBack(desk);
  const text = desk.opens.detail(entry.key)?.full ?? (await desk.handle.detail(entry.key));
  if (!text) return app.fail("T3 has kept no more about this.");
  const longest = Math.max(2, ...(text.match(/`+/gu) ?? []).map(({ length }) => length));
  const fence = "`".repeat(longest + 1);
  const lines = text.trimEnd().split("\n").length;
  if (!isSameBox()) return app.fail("The output was not quoted, because you went on.");
  if (isHere()) desk.go("write");
  desk.box.put(
    join(
      ofPiece({
        id: `output:${app.clock.now()}`,
        kind: "quote",
        label: `[Output: ${shortOf(entry.label)}, ${count(lines, "line")}]`,
        text: `\n${fence}\n${text.trimEnd()}\n${fence}\n`,
      }),
      fromText(" "),
    ),
  );
}
const shortOf = (text: string) => {
  const start = text.replace(/\s+/gu, " ");
  return start.length > QUOTED ? `${start.slice(0, QUOTED).trimEnd()}…` : start;
};
function quote(app: App, text: string) {
  const desk = deskOf(app);
  if (!desk) return;
  const short = shortOf(text);
  desk.go("write");
  desk.box.put(
    join(
      ofPiece({
        id: `quote:${app.clock.now()}`,
        kind: "quote",
        label: `[Quote: ${short}]`,
        text: `${text.replace(/^/gmu, "> ")}\n\n`,
      }),
      fromText(" "),
    ),
  );
}

const agentRow = (app: App, agent: AgentRow): PickRow => {
  const { key, depth, label, model, state, progress, thread, elsewhere, startedAt, endedAt } =
    agent;
  const asks = state === "waiting";
  return {
    key,
    icon: asks ? icon("input", { bold: true }) : icon(AGENT_SYMBOL[state]),
    title: `${"  ".repeat(depth)}${label}`,
    note: [model, elsewhere && `on ${elsewhere}`, asks ? "needs an answer" : progress]
      .filter(Boolean)
      .join("  "),
    ...(startedAt !== null && { right: running(startedAt, endedAt ?? app.clock.now()) }),
    disabled: thread === null ? "has no conversation" : null,
    run: () => {
      if (thread) app.openThread(thread, { aside: true });
    },
  };
};
function openAgents(app: App, desk: Desk) {
  const agents = app.client.agents(desk.ref);
  const stop = agents.subscribe(() => app.redraw("data"));
  app.open({
    kind: "pick",
    title: "Subagents",
    placeholder: "Type to filter",
    long: true,
    enter: "open",
    empty: agents.get().loading ? "Loading" : "This thread has started no agents.",
    rows: (query) =>
      agents
        .get()
        .agents.filter(({ label, model }) =>
          `${label} ${model}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((agent) => agentRow(app, desk.agents.asking(agent))),
    closed: () => {
      stop();
      agents.close();
    },
  });
}

async function sideChat(app: App, desk: Desk) {
  const isHere = app.here();
  const made = await app.busy("Opening a side chat", app.client.sideChat(desk.ref));
  if (!made.ok) app.fail(made.message);
  else if (isHere(SIDE_CHAT_WAITS)) app.openThread(made.ref, { aside: true });
}

export const moreActions = needing(
  {
    "box.attach": "orchestration:operate",
    "box.terminal": "orchestration:operate",
    "queue.up": "orchestration:operate",
    "queue.down": "orchestration:operate",
    "request.dismiss": "orchestration:operate",
    "thread.sideChat": "orchestration:operate",
  },
  [
    {
      id: "box.attach",
      name: "Attach file",
      terms: ["upload", "image", "picture", "folder", "add"],
      where: ["conversation"],
      when: (app) => deskOf(app) !== null,
      run: (app) => {
        const desk = deskOf(app);
        if (!desk) return;
        const { box } = desk;
        pickFile(app, {
          file: (path) => {
            desk.go("write");
            void box.attach({ path });
          },
          folder: (path) => {
            desk.go("write");
            box.put(fromText(`${path} `));
          },
        });
      },
    },
    {
      id: "box.terminal",
      name: "Attach terminal output",
      terms: ["shell", "log", "context", "add"],
      where: ["conversation"],
      when: (app) => {
        const desk = deskOf(app);
        if (!desk || !hasTerminals(desk)) return false;
        return desk.away() ? "The output is on the machine, which is not connected." : true;
      },
      run: (app) => {
        const desk = deskOf(app);
        if (desk) attachOutput(desk);
      },
    },
    {
      id: "message.quote",
      name: "Quote in your message",
      terms: ["reply", "cite"],
      where: READ,
      on: "message",
      when: (app) => quotable(app) !== null || marksCall(app) !== null,
      run: (app) => {
        const text = quotable(app);
        if (text !== null) quote(app, text);
        else void quoteCall(app);
      },
    },
    {
      id: "attachment.view",
      name: "Open in the viewer",
      terms: ["image", "file"],
      where: READ,
      on: "message",
      when: (app) => itemOf(app)?.kind === "attachment",
      run: (app) => {
        const item = itemOf(app);
        if (item?.kind === "attachment") deskOf(app)?.pictures.view(item.file);
      },
    },
    {
      id: "attachment.save",
      name: "Save the file",
      terms: ["download", "attachment"],
      where: READ,
      on: "message",
      when: (app) => itemOf(app)?.kind === "attachment",
      run: (app) => {
        const item = itemOf(app);
        if (item?.kind === "attachment") deskOf(app)?.pictures.save(item.file);
      },
    },
    {
      id: "queue.up",
      name: "Move up in the queue",
      keys: ["shift+up"],
      shown: "Shift+↑",
      where: READ,
      on: "message",
      help: "move a queued message",
      helpKeys: "Shift+↑↓",
      when: (app) => (queued(app)?.at ?? 0) > 0,
      run: (app) => move(app, -1),
    },
    {
      id: "queue.down",
      name: "Move down in the queue",
      keys: ["shift+down"],
      shown: "Shift+↓",
      where: READ,
      on: "message",
      when: (app) => {
        const found = queued(app);
        return found !== null && found.at < found.all.length - 1;
      },
      run: (app) => move(app, 1),
    },
    {
      id: "thread.agents",
      name: "Subagents",
      terms: ["agents", "tasks", "children"],
      where: ["conversation"],
      when: (app) => deskOf(app) !== null,
      run: (app) => {
        const desk = deskOf(app);
        if (desk) openAgents(app, desk);
      },
    },
    {
      id: "request.dismiss",
      name: "Dismiss the question",
      terms: ["close", "skip", "ignore", "answer"],
      where: ["conversation"],
      on: "thread",
      when: (app) => {
        const requests = deskOf(app)?.requests;
        return requests?.current()?.kind === "question" && (requests.keepsOpen() ?? true);
      },
      run: (app) => deskOf(app)?.requests.dismiss(),
    },
    {
      id: "thread.goal",
      name: "Goal",
      terms: ["objective", "target", "resume", "clear"],
      where: ["conversation"],
      when: (app) => deskOf(app)?.handle.get().goal != null,
      run: (app) => {
        const desk = deskOf(app);
        if (desk) openGoal(desk);
      },
    },
    {
      id: "thread.sideChat",
      name: "Side chat",
      terms: ["question", "aside", "btw"],
      where: ["conversation"],
      when: (app) => {
        const desk = deskOf(app);
        if (!desk) return false;
        if (desk.away()) return "A side chat needs the connection.";
        return desk.handle
          .get()
          .entries.some((entry) => entry.kind === "message" && entry.from === "agent")
          ? true
          : "A side chat needs at least one answer of the agent.";
      },
      run: (app) => {
        const desk = deskOf(app);
        if (desk) void sideChat(app, desk);
      },
    },
  ],
);
