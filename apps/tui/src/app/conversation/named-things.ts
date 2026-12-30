/** Threads and pull requests that a message names, to open them from there. */
import { matching } from "../matching.ts";
import { openPromptLink } from "../prompt-links/open.ts";
import type { App } from "../types.ts";
import { pullsNamed, threadsNamed } from "./references.ts";
import type { Desk } from "./types.ts";

const PROMPT = /https:\/\/app\.t3\.codes\/new\?[^\s)\]>"]+/gu;

interface Named {
  readonly key: string;
  readonly kind: "thread" | "pull request" | "prompt link";
  readonly title: string;
  readonly open: () => void;
}

export function namedThings({ app, ref, row }: Desk, text: string): ReadonlyArray<Named> {
  const projectId = row()?.projectId;
  const all: ReadonlyArray<Named> = [
    ...threadsNamed(text).map(({ thread, label }) => ({
      key: `${thread.environmentId}:${thread.threadId}`,
      kind: "thread" as const,
      title: app.rowOf(thread)?.title ?? label,
      open: () => app.openThread(thread, { over: true }),
    })),
    ...(projectId === undefined
      ? []
      : pullsNamed(text).map((pull) => ({
          key: pull.url,
          kind: "pull request" as const,
          title: `${pull.repository} #${pull.number}`,
          open: () =>
            void import("../pull-requests/pull-page.ts").then(({ openPullAt }) =>
              openPullAt(app, { environmentId: ref.environmentId, projectId }, pull),
            ),
        }))),
    ...[...text.matchAll(PROMPT)].map(([link]) => ({
      key: link,
      kind: "prompt link" as const,
      title: new URL(link).searchParams.get("prompt")?.split("\n", 1)[0] ?? link,
      open: () => void openPromptLink(app, link),
    })),
  ];
  return all.filter(({ key }, index) => all.findIndex((each) => each.key === key) === index);
}

export const chooseNamed = (app: App, named: ReadonlyArray<Named>): void =>
  app.open({
    kind: "pick",
    title: "What it names",
    placeholder: "Type to filter",
    enter: "open",
    rows: (query) =>
      matching(named, query, ({ title }) => [title]).map(({ key, kind, title, open }) => ({
        key,
        title,
        right: kind,
        run: open,
      })),
  });
