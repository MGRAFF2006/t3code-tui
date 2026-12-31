/** Opens a prompt link: its text stands in a box, and nothing goes out before somebody presses Enter. */
import type { PromptLink } from "../../client/areas/prompts/types.ts";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Project } from "../../client/types.ts";
import { count } from "../format.ts";
import { choicesFor, keepChoices, placeOf } from "../new-thread/kept.ts";
import { createNewThread } from "../new-thread/page.ts";
import { scratchProject } from "../new-thread/project.ts";
import { whenListed } from "../projects/add.ts";
import { startClone } from "../projects/clones.ts";
import { intoBox } from "../pull-requests/start.ts";
import type { App } from "../types.ts";

const LINK =
  /^(?:t3code(?:-[a-z]+)?:\/\/(?:new|threads)\b|https?:\/\/[^/\s]+\/(?:new\/?\?|\S*[?&]prompt=))/u;
/** Whether a text is worth asking: threads and addresses for pairing look different. */
export const isPromptLink = (text: string): boolean => LINK.test(text.trim());

const together = (before: string, text: string) =>
  before.trim() === "" ? text : text === "" ? before : `${before.trimEnd()}\n\n${text}`;

/** What somebody should know before they send it. */
function tell(app: App, { hidden, note }: PromptLink): void {
  const words = [
    hidden > 0 &&
      `${count(hidden, "character")} that nobody can see ${hidden === 1 ? "was" : "were"} taken out of this text. Read it before you send it.`,
    note,
  ].filter((each) => typeof each === "string");
  if (words.length > 0) app.fail(words.join(" "));
}

/** What was begun there stays in front of it. */
function write(app: App, project: Project, link: PromptLink, workspace: Workspace | null): void {
  // It keeps what is typed when it goes.
  if (app.page().key === "new-thread") app.leave(app.page());
  const place = placeOf(project);
  const draft = app.client.newDraft(project.environmentId, project.id);
  draft.takeOver();
  const before = choicesFor(app, place, draft.get());
  const text = together(draft.get(), link.text);
  draft.set(text);
  keepChoices(app, place, {
    text,
    model: link.model ?? before?.model ?? null,
    several: [],
    // A link never asks for more than the person has set.
    permissions: before?.permissions ?? null,
    mode: before?.mode ?? "default",
    workspace: workspace ?? before?.workspace ?? null,
  });
  app.push(createNewThread(app, { folder: null, project, workspace }));
  tell(app, link);
}

const AGAIN = "You went on before it was ready. Open the link again.";
function withPullRequest(app: App, project: Project, link: PromptLink): void {
  const { ref, number } = link.pullRequest!;
  if (ref === null) return;
  const checkOut = async () => {
    const isHere = app.here();
    const pull = app.client.pullRequest(ref);
    const out = await app.busy("Getting the branch ready", pull.checkOut());
    pull.close();
    if (!out.ok) app.fail(out.message, () => void checkOut());
    else if (isHere(AGAIN))
      write(app, project, link, { kind: "existing", path: out.path, branch: out.branch });
  };
  app.open({
    kind: "choose",
    title: `${link.repository?.name ?? project.title} #${number}`,
    text: "No thread works on this pull request yet.",
    answers: [
      { key: "1", label: "Check it out and write there", run: () => void checkOut() },
      {
        key: "2",
        label: "Look at it first",
        run: () =>
          void import("../pull-requests/pull-page.ts").then(({ createPullPage }) =>
            app.push(createPullPage(app, ref)),
          ),
      },
      { key: "n", label: "Neither", run: () => {} },
    ],
  });
}

export async function openPromptLink(app: App, address: string): Promise<void> {
  const { hosts, threads } = app.overview();
  const machine =
    threads[0]?.ref.environmentId ??
    hosts.find(({ phase }) => phase === "connected")?.environmentId ??
    null;
  const isHere = app.here();
  const read = await app.busy(
    "Reading the link",
    app.client.readPromptLink(address.trim(), machine),
  );
  if (!read.ok) return app.fail(read.message);
  if (!isHere(AGAIN)) return;
  const { link } = read;
  const withoutProject = async () => {
    if (machine === null) return app.fail("No machine is connected.");
    const stays = app.here();
    const project = await scratchProject(app, machine);
    if (project && stays(AGAIN)) write(app, project, link, null);
  };
  if (link.thread !== null) {
    if (app.rowOf(link.thread) === null)
      return app.fail("No connected machine has the thread of this link.");
    if (link.text === "") return app.openThread(link.thread);
    await intoBox(app, link.thread, link.text);
    return tell(app, link);
  }
  if (link.repository === null) return withoutProject();
  const { project: wanted, repository } = link;
  const project = app
    .overview()
    .projects.find((each) => each.id === wanted?.id && each.environmentId === wanted.environmentId);
  if (project) {
    if (link.pullRequest) withPullRequest(app, project, link);
    else write(app, project, link, null);
    return;
  }
  app.open({
    kind: "choose",
    title: repository.name,
    text: "No machine has a project of this repository.",
    answers: [
      ...(machine === null
        ? []
        : [
            {
              key: "1",
              label: "Clone it",
              note: repository.url,
              run: () => {
                const stays = app.here();
                startClone(app, machine, repository.url, (id) =>
                  whenListed(app, machine, id, (made) => {
                    if (link.pullRequest === null && stays()) write(app, made, link, null);
                    else app.whenQuiet("Open the link again when the clone is done.");
                  }),
                );
              },
            },
          ]),
      { key: "2", label: "Write without a project", run: () => void withoutProject() },
      { key: "n", label: "Do nothing", run: () => {} },
    ],
  });
}
