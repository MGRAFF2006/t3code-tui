/**
 * What this program leaves on a Linux desktop when somebody asks for it: an entry in the menu of programs, and T3's links.
 * An entry that only says it could open them can already get them, before T3's desktop app. So ours says it once a person
 * chose that, and it remembers who had them, who then gets them back.
 */
// oxlint-disable effecttsgo/node-builtin-import -- small files and small programs of the desktop, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { readText, removeFile } from "../../client/files.ts";
import { NAME, OLD_COMMAND } from "../../name.ts";

/** Its old name stays: the lists of the desktop say which program opens links by the name of this file. */
export const ENTRY = `${OLD_COMMAND}.desktop`;
const LINKS = "x-scheme-handler/t3code";

const dataFolder = () =>
  process.env.XDG_DATA_HOME || NodePath.join(NodeOS.homedir(), ".local/share");
const folders = () =>
  [dataFolder(), ...(process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":")].map(
    (folder) => NodePath.join(folder, "applications"),
  );
const applications = () => NodePath.join(dataFolder(), "applications");
export const entryPath = () => NodePath.join(applications(), ENTRY);

/** As the entry's own rules want it: first a word for `Exec`, then a value of the file. */
const execWord = (path: string) =>
  /^[\w@+=:,./-]+$/u.test(path)
    ? path
    : `"${path.replace(/["`$\\]/gu, "\\$&").replaceAll("%", "%%")}"`.replaceAll("\\", "\\\\");

export const entryText = (program: string, links: { readonly before: string | null } | null) =>
  `[Desktop Entry]
Type=Application
Name=${NAME}
GenericName=Coding agents
Comment=Your T3 Code threads in the terminal
Exec=${execWord(program)} --window %u
Icon=utilities-terminal
Terminal=false
Categories=Development;
${links === null ? "" : `MimeType=${LINKS};\nX-T3-Links-Before=${links.before ?? ""}\n`}`;

/** Other programs see the old or the new content, never a part. A file that is there keeps its rights. */
function replaceText(path: string, text: string): void {
  const fresh = `${path}.${process.pid}`;
  const mode = NodeFS.statSync(path, { throwIfNoEntry: false })?.mode ?? 0o644;
  try {
    NodeFS.writeFileSync(fresh, text, { mode });
    NodeFS.renameSync(fresh, path);
  } catch (error) {
    NodeFS.rmSync(fresh, { force: true });
    throw error;
  }
}

const refresh = () => run("update-desktop-database", [applications()]);

export interface Entry {
  /** Set while links are ours: which entry had them, null when none did. */
  readonly links: { readonly before: string | null } | null;
}

export function readEntry(): Entry | null {
  const text = readText(entryPath());
  if (text === null) return null;
  const before = /^X-T3-Links-Before=(.*)$/mu.exec(text)?.[1];
  return { links: before === undefined ? null : { before: before === "" ? null : before } };
}

export async function writeEntry(program: string, links: Entry["links"]): Promise<void> {
  NodeFS.mkdirSync(applications(), { recursive: true });
  replaceText(entryPath(), entryText(program, links));
  // Without it the desktop is only slower to notice.
  await refresh();
}

/**
 * After an update, when the program or what the menu says has another name than the entry. Only an entry that starts the
 * program in this folder is ours to change: there can be another installation.
 */
export async function renewEntry(program: string): Promise<void> {
  const entry = readEntry();
  if (entry === null) return;
  const old = NodePath.join(NodePath.dirname(program), OLD_COMMAND);
  const text = readText(entryPath());
  const starts = (path: string) => text?.includes(`\nExec=${execWord(path)} `) === true;
  if ((starts(old) || starts(program)) && text !== entryText(program, entry.links))
    await writeEntry(program, entry.links);
}

/** Takes our name out of the choices of the person's desktop. `xdg-mime` can only put another one there. */
function forgetChoice(): void {
  const config = process.env.XDG_CONFIG_HOME || NodePath.join(NodeOS.homedir(), ".config");
  for (const folder of [config, applications()]) {
    const path = NodePath.join(folder, "mimeapps.list");
    const text = readText(path);
    const next = text?.replace(
      /^(x-scheme-handler\/t3code=)(.*)\n?/gmu,
      (_, name: string, ids: string) => {
        const others = ids.split(";").filter((id) => id !== "" && id !== ENTRY);
        return others.length === 0 ? "" : `${name}${others.join(";")}\n`;
      },
    );
    if (next !== undefined && next !== text) replaceText(NodeFS.realpathSync(path), next);
  }
}

/** False when the desktop did not take it. */
export async function takeLinks(program: string): Promise<boolean> {
  const now = await linkProgram();
  const before = now?.id === ENTRY ? readEntry()?.links?.before : now?.id;
  await writeEntry(program, { before: before ?? null });
  if ((await run("xdg-mime", ["default", ENTRY, LINKS])) !== null) return true;
  await writeEntry(program, null);
  return false;
}

/** To the one that had them, if it is still there. Who took them from us since then keeps them. */
async function returnLinks({ links }: Entry): Promise<void> {
  if (links === null) return;
  const now = await linkProgram();
  if (now !== null && now.id !== ENTRY) return;
  forgetChoice();
  if (links.before !== null && nameOf(links.before) !== null)
    await run("xdg-mime", ["default", links.before, LINKS]);
}

export async function giveLinksBack(program: string): Promise<void> {
  const entry = readEntry();
  if (entry === null) return;
  await returnLinks(entry);
  await writeEntry(program, null);
}

export async function removeEntry(): Promise<void> {
  const entry = readEntry();
  if (entry === null) return;
  await returnLinks(entry);
  removeFile(entryPath());
  await refresh();
}

/** null when the program is not there, takes too long or fails. */
export function run(
  program: string,
  words: ReadonlyArray<string>,
  patience = 5_000,
): Promise<string | null> {
  return new Promise((resolve) => {
    NodeChildProcess.execFile(program, words, { timeout: patience }, (error, said) =>
      resolve(error ? null : said.trim()),
    );
  });
}

export interface LinkProgram {
  /** The name of its entry. */
  readonly id: string;
  readonly name: string;
}

export function nameOf(id: string): string | null {
  for (const folder of folders()) {
    try {
      const text = readText(NodePath.join(folder, id));
      const name = text === null ? undefined : /^Name=(.+)$/mu.exec(text)?.[1];
      if (name !== undefined) return name;
    } catch {
      // Another folder may have it.
    }
  }
  return null;
}

/** Which program gets `t3code://` now. null: none. */
export async function linkProgram(): Promise<LinkProgram | null> {
  const id = await run("xdg-mime", ["query", "default", LINKS]);
  if (id === null || id === "") return null;
  const name = nameOf(id);
  return name === null ? null : { id, name };
}
