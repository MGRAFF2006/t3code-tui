/** What was begun for a new thread, text and choices together, so that none comes back without the others. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { ModelChoice, Project } from "../../client/types.ts";
import type { App } from "../types.ts";

export interface Begun {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly text: string;
  readonly model: ModelSelection | null;
  readonly several: ReadonlyArray<ModelSelection>;
  /**
   * Only what somebody chose by hand for this very project. null: as the project is set. Up to 0.2.3 it was called
   * `permissions` and could come from another project, so that one is not read.
   */
  readonly ownPermissions?: RuntimeMode | null;
  readonly mode: ProviderInteractionMode;
  /** null: as the project is set. */
  readonly workspace: Workspace | null;
}

const NAME = "new-threads";
const MOST = 20;

/** The newest first, one for each project. */
export function readBegun(app: App): ReadonlyArray<Begun> {
  const text = app.kept.read(NAME);
  if (text === null) return [];
  try {
    const all: unknown = JSON.parse(text);
    // Only this file writes it, in one step.
    return Array.isArray(all) ? (all as ReadonlyArray<Begun>) : [];
  } catch {
    return [];
  }
}

const isFor =
  ({ environmentId, projectId }: Pick<Begun, "environmentId" | "projectId">) =>
  (begun: Begun) =>
    begun.environmentId === environmentId && begun.projectId === projectId;

export const begunFor = (app: App, project: Project): Begun | null =>
  readBegun(app).find(isFor({ environmentId: project.environmentId, projectId: project.id })) ??
  null;

/** The text that was typed last and not sent. */
export const lastText = (app: App): Begun | null =>
  readBegun(app).find(({ text }) => text.trim() !== "") ?? null;

/** The thread that was open when somebody left a text unsent, so that the way back from there finds it. */
const left = new WeakMap<App, { readonly begun: Begun; readonly from: string | null }>();
export function noteLeft(app: App, from: string | null): void {
  const begun = lastText(app);
  if (begun) left.set(app, { begun, from });
}
export function isReturning(app: App): boolean {
  const last = lastText(app);
  const before = left.get(app);
  return (
    last !== null &&
    before !== undefined &&
    before.from === app.openKey() &&
    isFor(before.begun)(last)
  );
}

/** The project of the text that was typed last and not sent. */
export function lastBegun(app: App): Project | null {
  const last = lastText(app);
  return (
    (last &&
      app
        .overview()
        .projects.find(
          (each) => each.id === last.projectId && each.environmentId === last.environmentId,
        )) ??
    null
  );
}

export function keepBegun(app: App, begun: Begun): void {
  const isIts = isFor(begun);
  const others = readBegun(app).filter((each) => !isIts(each));
  const problem = app.kept.write(NAME, JSON.stringify([begun, ...others].slice(0, MOST)));
  if (problem !== null) app.fail(problem);
}

export function forgetBegun(app: App, project: Project): void {
  const isIts = isFor({ environmentId: project.environmentId, projectId: project.id });
  const others = readBegun(app).filter((each) => !isIts(each));
  app.kept.write(NAME, others.length === 0 ? null : JSON.stringify(others));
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
