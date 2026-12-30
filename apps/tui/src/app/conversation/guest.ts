/** What a guest wrote, and requests of a T3 that is newer than this program. */
import type { GuestRequest } from "../../client/areas/guests/types.ts";
import type { Attachment } from "../../client/types.ts";
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import type { App } from "../types.ts";
import type { Choice } from "./request-types.ts";

const KNOWN: ReadonlySet<string> = new Set([
  "approval",
  "question",
  "secret",
  "feedback",
  "plan",
  "guest",
  "offer",
]);
export const isUnknown = ({ kind }: { readonly kind: string }) => !KNOWN.has(kind);
export const UNKNOWN_CHOICES: ReadonlyArray<Choice> = [
  { key: "b", label: "Open it in the browser" },
];
export const unknownLines = (kind: string, width: number): ReadonlyArray<Line> =>
  paragraph(`This program does not know “${kind}” yet. It can be answered in the browser.`, width, {
    style: QUIET,
  });

const sizeOf = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1_000))} kB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The safe answer stands first. Sending lets the words of a stranger work with what this thread may do. */
export const guestChoices = (
  { attachments }: GuestRequest,
  permissions: { readonly words: string; readonly asks: boolean },
): ReadonlyArray<Choice> => [
  {
    key: "n",
    label: "Dismiss it",
    note: attachments.length > 0 ? "deletes the files too" : undefined,
  },
  {
    key: "y",
    label: "Send it to the agent",
    note: `with the permissions of this thread: ${permissions.words}`,
    warning: !permissions.asks,
  },
  ...(attachments.length > 0 ? [{ key: "o", label: "Look at the files" }] : []),
];

/** Plain text, whatever a stranger wrote into it. */
export const guestLines = (
  { text, attachments }: GuestRequest,
  width: number,
): ReadonlyArray<Line> => [
  ...(text.trim() === "" ? [] : paragraph(text, width)),
  ...attachments.flatMap(({ name, sizeBytes }) =>
    paragraph([{ text: `[${name}]` }, quiet(`  ${sizeOf(sizeBytes)}`)], width),
  ),
];

export function lookAtFiles(
  app: App,
  files: ReadonlyArray<Attachment>,
  view: (file: Attachment) => void,
): void {
  const [only, ...others] = files;
  if (!only) return;
  if (others.length === 0) return view(only);
  app.open({
    kind: "pick",
    title: "Files of the guest",
    placeholder: "Type to filter",
    enter: "open",
    rows: (query) =>
      files
        .filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((file) => ({
          key: file.id,
          title: file.name,
          right: sizeOf(file.sizeBytes),
          run: () => view(file),
        })),
  });
}
