/** Hands a pull request to an agent: in a new thread on its branch, or in one there is. */
import type { PullRequest, PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { App } from "../types.ts";
import { type Begin, begin, intoBox, pickThread } from "./start.ts";

export interface Known {
  readonly ref: PullRequestRef;
  readonly title: string;
  readonly url: string;
  readonly branch: string;
}
export const reference = ({ ref, title, url }: Known) =>
  `pull request #${ref.number} “${title}” (${url})`;

export function workOn(
  app: App,
  known: Known,
  pull: PullRequest,
  text: string,
  isHere = app.here(),
): void {
  const { environmentId, projectId } = known.ref;
  const wanted: Begin = {
    project: { environmentId, projectId },
    text,
    workspace: async () => {
      // Git has a branch in one folder only. Is it the project's own, the work goes on there.
      const found = await app.client.branches(environmentId, projectId);
      const current = found.ok && found.branches.find((branch) => branch.current);
      if (current && current.name === known.branch)
        return { ok: true, workspace: { kind: "project" } };
      const out = await pull.checkOut();
      if (!out.ok) return out;
      if (!out.current)
        app.whenQuiet(
          "The worktree has commits or edits of its own, so it is not the newest state.",
        );
      return { ok: true, workspace: { kind: "existing", path: out.path, branch: out.branch } };
    },
    link: (handle) => handle.linkPullRequest(known.url),
  };
  void begin(app, wanted, isHere);
}

export interface Asked {
  readonly known: Known;
  /** What the bar stands at, so that the agent looks at the same place. */
  readonly context: string;
  /** Set when it is clear what is asked. Else the person writes it. */
  readonly question?: string;
  readonly start: (text: string) => void;
}

export function askAbout(app: App, { known, context, question, start }: Asked): void {
  const { number, environmentId } = known.ref;
  const text = `About ${reference(known)}:${context}\n\n`;
  app.open({
    kind: "choose",
    title: `Ask an agent about #${number}`,
    ...(question !== undefined && { text: question }),
    answers: [
      {
        key: "1",
        label: "In a new thread, on its branch",
        run: () => {
          if (question !== undefined) {
            start(`${text}${question}`);
            return;
          }
          app.open({
            kind: "ask",
            title: `Ask about #${number}`,
            placeholder: "What do you want to know, or have done?",
            multiline: true,
            enter: "start",
            run: (written) => {
              if (written.trim() === "") return "Write the question first.";
              start(`${text}${written.trim()}`);
              return null;
            },
          });
        },
      },
      {
        key: "2",
        label: "In a thread you have",
        run: () =>
          pickThread(app, environmentId, {
            title: "Ask in which thread?",
            enter: "write there",
            run: (ref) => void intoBox(app, ref, `${text}${question ?? ""}`.trimEnd()),
          }),
      },
    ],
  });
}
