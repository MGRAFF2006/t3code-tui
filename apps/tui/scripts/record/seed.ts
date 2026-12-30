/**
 * Fills the server of a recording. seed.ts STEP HOME SERVER_FOLDER, with these steps:
 * `files` projects and settings before the start, `old` finished threads, `age` puts them into the past while the server
 * is down, `live` the threads that wait for an answer, `later` one more of them.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- a plain program outside of T3
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { LATER, PROJECTS, type Thread, THREADS } from "./story.ts";

const [step, home, server] = process.argv.slice(2) as [string, string, string];
const HOUR = 3_600_000;
const data = NodePath.join(home, ".t3/userdata");
const noted = NodePath.join(home, "old-threads.json");
const folderOf = (project: string) => NodePath.join(home, "Projects", project);
const run = (command: string, args: ReadonlyArray<string>, cwd: string) =>
  NodeChildProcess.execFileSync(command, args, { cwd, encoding: "utf8" });
const t3 = (...args: ReadonlyArray<string>) => run("node", ["src/bin.ts", ...args], server);
const write = (path: string, text: string) => {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, text);
};
const start = ({ project, title, message }: Thread, ...more: ReadonlyArray<string>): string => {
  const said = t3(
    "thread",
    "start",
    folderOf(project),
    message,
    "--title",
    title,
    "--provider",
    "demo",
    "--model",
    "demo",
    "--local",
    "--json",
    ...more,
  );
  const id = /"(?:threadId|id)":\s*"([^"]+)"/u.exec(said)?.[1];
  if (id === undefined) throw new Error(`No thread was started: ${said}`);
  return id;
};

function files() {
  for (const [project, all] of Object.entries(PROJECTS)) {
    const folder = folderOf(project);
    for (const [path, text] of Object.entries(all)) write(NodePath.join(folder, path), text);
    run("git", ["init", "-q", "-b", "main"], folder);
    run("git", ["add", "."], folder);
    run(
      "git",
      ["-c", "user.name=demo", "-c", "user.email=demo@example.org", "commit", "-qm", "Start"],
      folder,
    );
  }
  const agent = NodePath.join(import.meta.dirname, "agent.ts");
  write(
    NodePath.join(data, "settings.json"),
    JSON.stringify({
      // In the other modes T3 answers approvals by itself.
      defaultRuntimeMode: "approval-required",
      providerInstances: {
        demo: {
          driver: "acpRegistry",
          displayName: "Demo",
          config: { source: "local", commandPath: process.execPath, commandArgs: [agent] },
        },
      },
    }),
  );
}

function old() {
  for (const project of Object.keys(PROJECTS)) t3("project", "add", folderOf(project));
  const ids = THREADS.filter(({ hoursAgo }) => hoursAgo !== undefined)
    .toSorted((a, b) => b.hoursAgo! - a.hoursAgo!)
    .map((thread) => {
      const id = start(thread, "--wait");
      if (thread.settled) t3("thread", "settle", id);
      return [id, thread.hoursAgo] as const;
    });
  write(noted, JSON.stringify(ids));
}

/** Moves every time in every row of a thread. The server is down, so nobody has the old ones in mind. */
function age() {
  const ids = JSON.parse(NodeFS.readFileSync(noted, "utf8")) as ReadonlyArray<[string, number]>;
  const database = new NodeSqlite.DatabaseSync(NodePath.join(data, "statev2.sqlite"));
  const parts = database
    .prepare("SELECT type, name, sql FROM sqlite_master")
    .all() as unknown as ReadonlyArray<{
    readonly type: string;
    readonly name: string;
    readonly sql: string | null;
  }>;
  // Only times change, so nothing that counts or searches has to follow. And much of it needs functions of T3.
  const triggers = parts.filter(({ type }) => type === "trigger");
  for (const { name } of triggers) database.exec(`DROP TRIGGER "${name}"`);
  for (const { type, name: table, sql } of parts) {
    if (type !== "table" || sql === null || /WITHOUT ROWID/iu.test(sql)) continue;
    const columns = database
      .prepare(`PRAGMA table_info("${table}")`)
      .all()
      .map(({ name }) => String(name));
    if (!columns.includes("thread_id")) continue;
    for (const [id, hours] of ids) {
      const earlier = (text: string) =>
        text.replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z/gu, (time) =>
          new Date(Date.parse(time) - hours * HOUR).toISOString(),
        );
      const rows = database
        .prepare(`SELECT rowid AS row_, * FROM "${table}" WHERE thread_id = ?`)
        .all(id);
      for (const row of rows)
        for (const column of columns) {
          const value = row[column];
          if (typeof value !== "string" || earlier(value) === value) continue;
          database
            .prepare(`UPDATE "${table}" SET "${column}" = ? WHERE rowid = ?`)
            .run(earlier(value), Number(row.row_));
        }
    }
  }
  for (const { sql } of triggers) if (sql !== null) database.exec(sql);
  database.close();
}

if (step === "files") files();
else if (step === "old") old();
else if (step === "age") age();
else if (step === "live")
  THREADS.filter(({ hoursAgo }) => hoursAgo === undefined).forEach((each) => start(each));
else if (step === "later") LATER.forEach((each) => start(each));
else throw new Error(`There is no step ${step}.`);
