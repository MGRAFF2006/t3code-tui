/** A whole conversation as a Markdown file: what was said, with one line for each piece of work. */
import type { Entry, ThreadHandle, ThreadRow } from "../../client/types.ts";
import { readable } from "../conversation/contexts.ts";
import { saveCopy } from "../files/save.ts";
import type { App } from "../types.ts";

const stamp = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short" });

function textOf(entry: Entry): string | null {
  switch (entry.kind) {
    case "message": {
      const who =
        entry.from === "agent" ? "Agent" : entry.from === "you" ? "You" : "Another thread";
      const words = entry.from === "agent" ? entry.text : readable(entry.text);
      const files = entry.attachments.map(({ name }) => `- Attached: ${name}`).join("\n");
      return [`## ${who}, ${stamp.format(entry.at)}`, words.trim(), files]
        .filter(Boolean)
        .join("\n\n");
    }
    case "fold":
    case "work":
    case "tool":
    case "subagent":
      return `*${entry.label}*`;
    case "changes":
      return `*Changed ${entry.files} files, +${entry.additions} −${entry.deletions}*`;
    case "error":
      return `> Error: ${entry.text}`;
    case "tasks":
      return entry.tasks
        .map(({ text, status }) => `- [${status === "completed" ? "x" : " "}] ${text}`)
        .join("\n");
    default:
      return null;
  }
}

export const asMarkdown = (row: ThreadRow, entries: ReadonlyArray<Entry>): string =>
  [
    `# ${row.title}`,
    [row.projectTitle, row.branch, row.modelLabel].filter(Boolean).join(", "),
    ...entries.flatMap((entry) => textOf(entry) ?? []),
  ].join("\n\n") + "\n";

/** Everything from the first message on. False when an older part could not be fetched. */
async function loadAll(handle: ThreadHandle): Promise<string | null> {
  for (let known = -1; handle.get().hasEarlier;) {
    const loaded = await handle.loadEarlier();
    if (!loaded.ok) return loaded.message;
    // A page that brings nothing must not be asked for again and again.
    if (handle.get().entries.length === known) return null;
    known = handle.get().entries.length;
  }
  return null;
}

const nameOf = (title: string) =>
  `${
    title
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/gu, "")
      .slice(0, 60) || "thread"
  }.md`;

export async function exportThread(app: App, row: ThreadRow): Promise<void> {
  const handle = app.client.open(row.ref);
  try {
    if (handle.get().loading)
      await app.busy(
        "Loading the thread",
        new Promise<void>((resolve) => {
          const stop = handle.subscribe(() => {
            if (handle.get().loading) return;
            stop();
            resolve();
          });
        }),
      );
    const problem = await app.busy("Loading the whole conversation", loadAll(handle));
    if (problem !== null) {
      app.fail(problem, () => void exportThread(app, row));
      return;
    }
    const text = asMarkdown(row, handle.get().entries);
    saveCopy(app, row.ref, nameOf(row.title), new TextEncoder().encode(text));
  } finally {
    handle.close();
  }
}
