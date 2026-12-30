/** Work that begins at a pull request or an issue: a thread for it, or its address in the box of one that is open. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Result, T3Client, ThreadHandle, ThreadRef } from "../../client/types.ts";
import { matching } from "../matching.ts";
import { toBoxIfHere } from "../to-box.ts";
import type { App } from "../types.ts";

type Project = Pick<ThreadRef, "environmentId"> & {
  readonly projectId: Parameters<T3Client["startThread"]>[0]["projectId"];
};

/** Runs something on a thread that may not be open. */
export async function withThread<A>(
  app: App,
  ref: ThreadRef,
  run: (handle: ThreadHandle) => Promise<A>,
): Promise<A> {
  const handle = app.client.open(ref);
  try {
    return await run(handle);
  } finally {
    handle.close();
  }
}

/** Resolves as soon as its first state is there. */
export const loaded = (handle: ThreadHandle): Promise<void> =>
  new Promise((resolve) => {
    let stop = () => {};
    const look = () => {
      if (handle.get().loading) return;
      stop();
      resolve();
    };
    stop = handle.subscribe(look);
    look();
  });

const modelOf = (app: App): ModelSelection | null =>
  app.page().carries?.()?.model ?? app.target()?.model ?? null;

export interface Begin {
  readonly project: Project;
  readonly text: string;
  readonly workspace: () => Promise<
    | { readonly ok: true; readonly workspace: Workspace }
    | { readonly ok: false; readonly message: string }
  >;
  /** Ties the new thread to what it is about. */
  readonly link: (handle: ThreadHandle) => Promise<Result>;
}

export async function begin(
  app: App,
  { project, text, workspace, link }: Begin,
  /** Where something had to be read first, as it was before that. */
  isHere = app.here(),
): Promise<void> {
  const model = modelOf(app);
  const again = () => void begin(app, { project, text, workspace, link });
  const place = await app.busy("Getting the branch ready", workspace());
  if (!place.ok) {
    app.fail(place.message, again);
    return;
  }
  const started = await app.busy(
    "Starting",
    app.client.startThread({
      ...project,
      text,
      model,
      workspace: place.workspace,
    }),
  );
  if (!started.ok) {
    app.fail(started.message, again);
    return;
  }
  if (isHere("Started. The new thread is in the list.")) app.openThread(started.ref);
  await app.act(() => withThread(app, started.ref, link));
}

/** Puts text at the end of what somebody writes in a thread, and goes there. */
export async function intoBox(app: App, ref: ThreadRef, text: string): Promise<void> {
  const isHere = app.here();
  await withThread(app, ref, async ({ draft }) => {
    const before = draft.get().trimEnd();
    draft.set(before === "" ? `${text} ` : `${before}\n\n${text} `);
  });
  toBoxIfHere(app, ref, "It is in your next message.", isHere);
}

/** Threads of one machine, the open one first. */
export function pickThread(
  app: App,
  environmentId: ThreadRef["environmentId"],
  options: {
    readonly title: string;
    readonly enter: string;
    readonly run: (ref: ThreadRef, title: string) => void;
  },
): void {
  const open = app.openKey();
  const threads = app
    .overview()
    .threads.filter((row) => row.ref.environmentId === environmentId)
    .toSorted((a, b) => Number(b.key === open) - Number(a.key === open));
  app.open({
    kind: "pick",
    title: options.title,
    placeholder: "Type a part of its title",
    enter: options.enter,
    long: true,
    empty: "No thread has this in its title.",
    rows: (query) =>
      matching(threads, query.trim(), ({ title, projectTitle }) => [title, projectTitle]).map(
        (row) => ({
          key: row.key,
          title: row.title,
          right: row.key === open ? "open now" : row.projectTitle,
          run: () => options.run(row.ref, row.title),
        }),
      ),
  });
}
