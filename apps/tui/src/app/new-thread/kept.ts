/**
 * What was begun for a new thread. The text and its files are in the client's draft of the project, one for each window,
 * and what was chosen for it is a line beside it (client/drafts.ts). So no window shows or sends what stands in another
 * one that still runs, and what a window leaves behind is found by the next one.
 */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Draft, ModelChoice, Project } from "../../client/types.ts";
import type { App } from "../types.ts";

type Place = Pick<Begun, "environmentId" | "projectId">;
export const placeOf = ({ environmentId, id }: Pick<Project, "environmentId" | "id">): Place => ({
  environmentId,
  projectId: id,
});

export interface Choices {
  readonly model: ModelSelection | null;
  readonly several: ReadonlyArray<ModelSelection>;
  /** Only what somebody chose by hand in this very project. null: as the project is set. */
  readonly permissions: RuntimeMode | null;
  readonly mode: ProviderInteractionMode;
  /** null: as the project is set. */
  readonly workspace: Workspace | null;
}
export interface Begun extends Choices {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly text: string;
  /** How many files wait with it. */
  readonly files?: number;
}

export const isSamePlace = (one: Place, other: Place): boolean =>
  one.environmentId === other.environmentId && one.projectId === other.projectId;

const ASIDE = ":aside";
/** What waits for the thread after the next one: files and a text that were parted from what stands in the box. */
export const asideOf = (app: App, { environmentId, projectId }: Place): Draft =>
  app.client.newDraft(environmentId, `${projectId}${ASIDE}` as ProjectId);

const lineOf = ({ projectId }: Place) => `new-thread:${projectId}`;
/** The choices and the text they were made for. Two windows can have left different ones. */
type Kept = Choices & { readonly text: string };
const isFor = (kept: Kept, text: string) => {
  const [one, other] = [kept.text.trim(), text.trim()];
  if (one === "" || other === "") return one === other;
  // The last letters can have reached the disk without the choices.
  return one.startsWith(other) || other.startsWith(one);
};

export function keepChoices(app: App, place: Place, kept: Kept): void {
  const { text, model, several, permissions, mode, workspace } = kept;
  app.client
    .lineDraft(place.environmentId, lineOf(place))
    .set(JSON.stringify({ text, model, several, permissions, mode, workspace }));
}
export const forgetChoices = (app: App, place: Place): void =>
  void app.client.takeLines(place.environmentId, lineOf(place));

/** What was chosen for this text, here or in a window that ended. Whatever belonged to another text is forgotten. */
export function choicesFor(app: App, place: Place, text: string): Choices | null {
  const all = app.client.takeLines(place.environmentId, lineOf(place)).flatMap((line) => {
    try {
      // Only this file writes it, in one step.
      return [JSON.parse(line) as Kept];
    } catch {
      return [];
    }
  });
  const found = all.find((kept) => isFor(kept, text)) ?? null;
  if (found !== null) keepChoices(app, place, { ...found, text });
  return found;
}

/** The message that is on its way. Its text is still in the draft of its project. */
export interface Flight {
  /** The choices, with the text that was sent. */
  readonly begun: Begun;
  /** What was typed since. */
  readonly typed: () => string;
}
export const flights = new WeakMap<App["client"], Flight>();
export const flightOf = (app: App): Flight | null => flights.get(app.client) ?? null;

export interface Waiting extends Place {
  readonly text: string;
  readonly files: number;
}
/** What was typed last and not sent, or was only given files. */
export function lastText(app: App): Waiting | null {
  const flight = flightOf(app);
  for (const each of app.client.newDrafts()) {
    if (each.isElsewhere || (each.text.trim() === "" && each.files === 0)) continue;
    const projectId = each.projectId.replace(new RegExp(`${ASIDE}$`, "u"), "") as ProjectId;
    const place = { environmentId: each.environmentId, projectId };
    if (flight !== null && isSamePlace(flight.begun, place)) continue;
    return { ...place, text: each.text, files: each.files };
  }
  return null;
}

/** The thread that was open when somebody left a text unsent, so that the way back from there finds it. */
const left = new WeakMap<App, { readonly place: Place; readonly from: string | null }>();
export function noteLeft(app: App, from: string | null): void {
  const place = lastText(app);
  if (place) left.set(app, { place, from });
}
export function isReturning(app: App): boolean {
  const last = lastText(app);
  const before = left.get(app);
  return (
    last !== null &&
    before !== undefined &&
    before.from === app.openKey() &&
    isSamePlace(before.place, last)
  );
}

/** The project of the text that was typed last and not sent. */
export function lastBegun(app: App): Project | null {
  const last = lastText(app);
  return (last && app.overview().projects.find((each) => isSamePlace(placeOf(each), last))) ?? null;
}

/** One below the other, without an empty line for a part that is not there. */
export const together = (...parts: ReadonlyArray<string>): string =>
  parts.filter((part) => part !== "").join("\n");

/** Puts a text before whatever waits for the next thread in the same project. */
export function putBack(app: App, begun: Begun, text: string): void {
  if (text.trim() === "") return;
  const draft = app.client.newDraft(begun.environmentId, begun.projectId);
  draft.takeOver();
  const there = draft.get();
  // A message that never left is still there.
  const next = text.includes(there.trim())
    ? text
    : there.includes(text.trim())
      ? there
      : together(text, there);
  draft.set(next);
  keepChoices(app, begun, { ...begun, text: next });
}

/** From the one that asks most to the one that asks nothing. */
const WIDTH: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];

/** The widest permission this model knows that allows no more than the wanted one. null: it knows none. */
export function notWider(wanted: RuntimeMode, choice: ModelChoice | null): RuntimeMode | null {
  if (choice === null || choice.runtimeModes.includes(wanted)) return wanted;
  const most = WIDTH.indexOf(wanted);
  return (
    WIDTH.slice(0, most)
      .toReversed()
      .find((mode) => choice.runtimeModes.includes(mode)) ?? null
  );
}

export const narrower = (one: RuntimeMode, other: RuntimeMode): RuntimeMode =>
  WIDTH.indexOf(one) < WIDTH.indexOf(other) ? one : other;
