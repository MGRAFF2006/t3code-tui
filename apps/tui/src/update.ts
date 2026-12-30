/**
 * Keeping the installed program current, and taking it away again. Loaded before anything else, so it only knows files.
 * The work is done by `scripts/install.sh`, which the build puts into the program.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-fetch, effecttsgo/global-date, effecttsgo/global-timers -- runs before the Effect runtime exists
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { installer, version } from "./about.ts";
import { clientFolders, readText, removeFile, writeText } from "./client/files.ts";

/**
 * What was started: usually the small parent that puts the terminal back after a crash (scripts/parent), with this program in
 * the folder .t3-tui beside it. Nothing that is started from here should take itself for that program, or get what the parent
 * only set for this one.
 */
const parent = process.env.T3_TUI_PARENT;
delete process.env.T3_TUI_PARENT;
for (const name of (process.env.T3_TUI_SET ?? "").split(","))
  if (name !== "") delete process.env[name];
delete process.env.T3_TUI_SET;
const installed = () => {
  const own = NodeFS.realpathSync(process.execPath);
  const isInside = parent !== undefined && NodePath.dirname(own) === folderOf(parent);
  return isInside
    ? { command: parent, inside: NodePath.dirname(own) }
    : { command: own, inside: null };
};
/** What starts this program again, also after an update. null when it runs from source. */
export const installedCommand = () => (installer === null ? null : installed().command);
const folderOf = (command: string) => NodePath.join(NodePath.dirname(command), ".t3-tui");

const RELEASES = "/repos/MGRAFF2006/t3code-tui/releases?per_page=30";
const DAY = 24 * 60 * 60 * 1_000;

/**
 * `t3-tui update` and `t3-tui --uninstall`. Returns the exit code, or null when the program was started for something
 * else.
 */
export async function ownCommand(given: ReadonlyArray<string>): Promise<number | null> {
  if (given.length !== 1) return null;
  if (given[0] === "update") return update();
  if (given[0] === "--uninstall") return uninstall();
  return null;
}

async function update(): Promise<number> {
  if (installer === null) {
    console.error("This runs from source. Update the checkout instead.");
    return 1;
  }
  const { spawn } = await import("node:child_process");
  const { command } = installed();
  return new Promise((resolve) => {
    const child = spawn("/bin/sh", ["-s"], {
      stdio: ["pipe", "inherit", "inherit"],
      env: { ...process.env, T3_TUI_BIN: NodePath.dirname(command), T3_TUI_UPDATE: "1" },
    });
    child.on("error", (error) => {
      console.error(`The update could not start: ${error.message}`);
      resolve(1);
    });
    child.on("close", (code) => resolve(code ?? 1));
    child.stdin.on("error", () => {});
    child.stdin.end(installer);
  });
}

async function uninstall(): Promise<number> {
  if (installer === null) {
    console.error("This runs from source, so there is nothing to remove.");
    return 1;
  }
  const { command: program, inside } = installed();
  try {
    NodeFS.rmSync(program);
    if (inside !== null) NodeFS.rmSync(inside, { recursive: true, force: true });
  } catch (error) {
    console.error(
      `${program} could not be removed: ${error instanceof Error ? error.message : ""}`,
    );
    return 1;
  }
  console.log(`Removed ${program}.`);
  await (await import("./app/desktop/entry.ts")).removeEntry();
  const { cache, config, state } = clientFolders();
  removeFile(cache);
  const kept = [config, state].filter((folder) => NodeFS.existsSync(folder));
  if (kept.length === 0) return 0;
  const names = kept.join(" and ");
  if (!process.stdin.isTTY) {
    console.log(`Your settings, sign-ins and drafts are still in ${names}.`);
    return 0;
  }
  const { createInterface } = await import("node:readline/promises");
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const ended = new Promise<string>((resolve) => lines.once("close", () => resolve("")));
  const answer = await Promise.race([
    lines.question(`Remove your settings, sign-ins and drafts in ${names} as well? [y/N] `),
    ended,
  ]);
  lines.close();
  if (/^\s*(?:y|yes|j|ja)\s*$/i.test(answer)) {
    for (const folder of kept) removeFile(folder);
    console.log("Removed.");
  } else console.log("They stay there.");
  return 0;
}

/** Whether a release is newer than this program: numbers first, then 0.3.0-beta.2 comes before 0.3.0. */
export function isNewer(candidate: string, than: string): boolean {
  const parts = (text: string) => {
    const [numbers = "", ...early] = text.split("+")[0]!.split("-");
    return { numbers: numbers.split(".").map(Number), early: early.join("-") };
  };
  const [one, other] = [parts(candidate), parts(than)];
  for (let index = 0; index < 3; index += 1) {
    const difference = (one.numbers[index] ?? 0) - (other.numbers[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  if (one.early === other.early || one.early === "") return one.early !== other.early;
  return other.early !== "" && one.early.localeCompare(other.early, "en", { numeric: true }) > 0;
}

/**
 * Says once a day whether there is a newer version. It asks nobody but GitHub, sends nothing about the person or the
 * machine, never holds up the start and never complains. `T3_TUI_NO_UPDATE_CHECK=1` or `enabled: false` turns it off.
 * `onNewer` is called at most once, with the version that `t3-tui update` would bring.
 */
export function watchForUpdate(options: {
  readonly enabled: boolean;
  readonly onNewer: (version: string) => void;
}): void {
  if (!options.enabled || installer === null || process.env.T3_TUI_NO_UPDATE_CHECK) return;
  const file = NodePath.join(clientFolders().cache, "update.json");
  setTimeout(() => {
    void check(file).then(
      (newest) => {
        if (newest !== null && isNewer(newest, version)) options.onNewer(newest);
      },
      () => {},
    );
  }, 5_000).unref();
}

async function check(file: string): Promise<string | null> {
  const saved = lastCheck(file);
  const age = Date.now() - saved.checked;
  if (age >= 0 && age < DAY) return saved.newest;
  // Written first, so that several running clients and a machine without a network do not keep asking.
  writeText(file, JSON.stringify({ ...saved, checked: Date.now() }));
  const server = process.env.T3_TUI_SERVER || "https://api.github.com";
  const response = await fetch(`${server}${RELEASES}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "t3-tui" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return saved.newest;
  const releases: unknown = await response.json();
  const newest = Array.isArray(releases)
    ? releases
        .map((release: { readonly tag_name?: unknown }) => String(release?.tag_name))
        .find((tag) => tag.startsWith("tui-v"))
        ?.slice("tui-v".length)
    : undefined;
  if (newest === undefined) return saved.newest;
  writeText(file, JSON.stringify({ checked: Date.now(), newest }));
  return newest;
}

function lastCheck(file: string): { readonly checked: number; readonly newest: string | null } {
  try {
    const saved = JSON.parse(readText(file) ?? "{}") as Readonly<Record<string, unknown>>;
    return {
      checked: typeof saved.checked === "number" ? saved.checked : 0,
      newest: typeof saved.newest === "string" ? saved.newest : null,
    };
  } catch {
    return { checked: 0, newest: null };
  }
}
