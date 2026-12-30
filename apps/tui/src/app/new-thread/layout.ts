/** A project can bring commands that lay out its worktrees. T3 runs them only after a person has read them. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { App } from "../types.ts";

/** Goes on at once when there is nothing to approve. `stopped` runs when the person says no. */
export async function withLayout(
  app: App,
  environmentId: EnvironmentId,
  projectId: ProjectId,
  use: () => void,
  stopped: () => void,
  /** Somebody who types on must not say yes to commands with a letter of the next message. */
  isHere = app.here(),
): Promise<void> {
  const { client } = app;
  const found = await client.layoutCommands(environmentId, projectId);
  if (!found.ok) {
    app.fail(found.message);
    stopped();
    return;
  }
  const waiting = found.commands.filter(({ approved }) => !approved);
  if (waiting.length === 0) {
    use();
    return;
  }
  if (!isHere()) {
    stopped();
    app.fail(
      "This project wants to run commands for its worktrees, and you went on before that was known. Try it again to read them.",
    );
    return;
  }
  let answered = false;
  app.open({
    kind: "choose",
    title: "This project wants to run commands for its worktrees",
    text: waiting
      .map(
        ({ kind, command }) => `${kind === "create" ? "To make one" : "To remove one"}: ${command}`,
      )
      .join("\n"),
    answers: [
      {
        key: "y",
        label: "Approve them, for this one and the next",
        run: () => {
          answered = true;
          void client.approveLayoutCommands(environmentId, projectId, waiting).then((done) => {
            if (done.ok) use();
            else {
              app.fail(done.message);
              stopped();
            }
          });
        },
      },
      { key: "n", label: "Do not run them, and start no worktree", run: () => {} },
    ],
    closed: () =>
      queueMicrotask(() => {
        if (!answered) stopped();
      }),
  });
}
