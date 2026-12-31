/** A pull request in T3's words, or in one's own. For the second T3 has no way, so the forge's page is opened filled in. */
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { browse } from "../browse.ts";
import { halfWritten } from "../half-written.ts";
import type { App } from "../types.ts";
import { confirmed } from "./commit.ts";
import type { Repository } from "./repository.ts";

/** What was written is kept for each repository of a thread until its page was opened. */
function openWriting(
  app: App,
  environmentId: EnvironmentId,
  key: string,
  repository: Repository,
  onNewBranch: boolean,
  close: () => void,
): void {
  const title = halfWritten(app, environmentId, `pull request title:${key}`);
  const text = halfWritten(app, environmentId, `pull request text:${key}`);
  let going = false;

  const go = async () => {
    going = true;
    app.closeSheets();
    const isHere = app.here();
    const own = { title: title.get().trim(), text: text.get() };
    let page: { readonly url: string; readonly withoutText: boolean } | null = null;
    await repository.run("Pushing", async (git) => {
      if (onNewBranch) {
        const moved = await git.run("push", { onNewBranch });
        if (!moved.ok) return moved;
      }
      const made = await git.pullRequestPage(own);
      if (!made.ok) return made;
      page = made;
      return { ok: true, title: "Pushed", detail: null, url: made.url };
    });
    close();
    const opened = page as { readonly url: string; readonly withoutText: boolean } | null;
    if (!opened) return;
    title.set("");
    text.set("");
    browse(app, opened.url);
    if (!opened.withoutText) return;
    if (!isHere()) {
      app.copy(own.text, "The text was too long for the address. It is");
      return;
    }
    app.open({
      kind: "text",
      title: "Paste the text yourself",
      status: "It is too long to go along in the address",
      foot: () => "The title is filled in there already.",
      keys: [{ key: "c", label: "copy", run: () => app.copy(own.text, "Text") }],
      lines: (width) => paragraph(own.text, width),
    });
  };

  app.open({
    kind: "form",
    title: "Pull request in your own words",
    closed: () => {
      if (!going) close();
    },
    rows: () => {
      const name = title.get().trim();
      const lines = text.get().trim().split("\n");
      return [
        {
          ...formRow("title", "Title", name === "" ? "none yet" : name),
          writes: true,
          run: () =>
            app.open({
              kind: "ask",
              title: "Title of the pull request",
              placeholder: "What it does, in a line",
              text: title.get(),
              draft: title,
              enter: "keep",
              run: () => null,
            }),
        },
        {
          ...formRow(
            "text",
            "Text",
            lines[0] === "" ? "none" : lines[0]!,
            lines.length > 1 ? "and more" : undefined,
          ),
          writes: true,
          run: () =>
            app.open({
              kind: "ask",
              title: "Text of the pull request",
              placeholder: "What changes and why",
              text: text.get(),
              draft: text,
              multiline: true,
              enter: "keep",
              run: () => null,
            }),
        },
        {
          ...formAction("go", "Push, then create it in the browser"),
          disabled: name === "" ? "It needs a title." : null,
          run: () => void go(),
        },
      ];
    },
  });
}

export function openPullRequest(
  app: App,
  environmentId: EnvironmentId,
  key: string,
  repository: Repository,
  close: () => void,
): void {
  let begun = false;
  const closed = () => {
    if (!begun) close();
  };
  /** Asks first when it would come from the default branch. */
  const onBranch = (use: (onNewBranch: boolean) => void) => {
    begun = true;
    let answered = false;
    confirmed(
      app,
      repository.state(),
      "create_pr",
      (onNewBranch) => {
        answered = true;
        use(onNewBranch);
      },
      () => {
        if (!answered) close();
      },
    );
  };
  app.open({
    kind: "choose",
    title: "Create pull request",
    closed: () => queueMicrotask(closed),
    answers: [
      {
        key: "1",
        label: "T3 writes title and text from the changes",
        run: () =>
          onBranch(
            (onNewBranch) =>
              void repository
                .run("Creating the pull request", (git) =>
                  git.run("create_pr", onNewBranch ? { onNewBranch } : {}),
                )
                .finally(close),
          ),
      },
      {
        key: "2",
        label: "Write it yourself (opens the browser)",
        run: () =>
          onBranch((onNewBranch) =>
            openWriting(app, environmentId, key, repository, onNewBranch, close),
          ),
      },
    ],
  });
}
