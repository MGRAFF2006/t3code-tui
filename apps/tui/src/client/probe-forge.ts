/**
 * Pull requests and issues. Needs the fake host of `scripts/dev-fake-github.ts`, its project added, and for everything that
 * writes a host that keeps what is written (the fake one only answers reads).
 */
import type { Issue } from "./areas/issues/types.ts";
import type { PullRequest } from "./areas/pulls/types.ts";
// oxlint-disable effecttsgo/global-date -- a plain script
import { ofKind, replay, report, until } from "./probe-tools.ts";
import type { Result, T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

/** Does something and waits until the page itself shows it. */
async function shows<S>(
  name: string,
  source: { get(): S; subscribe(listener: () => void): () => void },
  act: () => Promise<Result>,
  wanted: (state: S) => boolean,
) {
  const result = await act();
  report(name, result.ok && (await until(source, wanted, 10_000)), said(result));
}

async function pulls(client: T3Client) {
  const list = client.pullRequests();
  report(
    "the list arrives",
    await until(list, ({ rows, loading }) => !loading && rows.length >= 5),
    { ...list.get(), rows: list.get().rows.map(({ key }) => key) },
  );
  const [row, second, third] = [1, 2, 3].map((number) =>
    list.get().rows.find(({ ref }) => ref.host === "bench.test" && ref.number === number),
  );
  if (!row || !second || !third) return list.close();
  report("with checks and branch", row.checks !== null && row.branch === "bench/feature", row);
  list.set({ involvement: "authored" });
  report("filtering loads again", await until(list, ({ loading }) => !loading), list.get().problem);
  list.close();

  const page = client.pullRequest(row.ref);
  report(
    "one opens with its discussion",
    await until(
      page,
      ({ details }) => (details?.discussion.length ?? 0) > 2 && (details?.checks.length ?? 0) > 1,
    ),
    {
      problem: page.get().problem,
      ...page.get().details,
      text: "",
      discussion: page.get().details?.discussion.map(({ kind }) => kind),
    },
  );
  const comments = (one: PullRequest) =>
    one.get().details?.discussion.flatMap((entry) => (entry.kind === "comment" ? [entry] : [])) ??
    [];
  const threads = () =>
    page.get().details?.discussion.flatMap((entry) => (entry.kind === "thread" ? [entry] : [])) ??
    [];
  const word = `Größe ${Date.now()}`;
  await shows(
    "comment",
    page,
    () => page.comment(word),
    () => comments(page).some(({ text }) => text === word),
  );
  const own = comments(page).find(({ text }) => text === word);
  report("an own comment can be edited", own?.editable === "issue-comment", own);
  if (own?.editable)
    await shows(
      "edit it",
      page,
      () => page.editRemark(own.id, "issue-comment", `${word}!`),
      () => comments(page).some(({ text }) => text === `${word}!`),
    );
  const thread = threads()[0];
  report(
    "a review thread names its line",
    thread?.path === "src/module0.ts" && thread.line === 3,
    thread,
  );
  if (thread) {
    await shows(
      "reply",
      page,
      () => page.reply(thread.id, word),
      () => threads()[0]?.remarks.at(-1)?.text === word,
    );
    await shows(
      "resolve",
      page,
      () => page.resolve(thread.id, true),
      () => threads()[0]?.resolved === true,
    );
    await shows(
      "reopen a thread",
      page,
      () => page.resolve(thread.id, false),
      () => threads()[0]?.resolved === false,
    );
  }
  const reacted = (on: boolean) => () =>
    page.get().details?.reactions.some(({ content, mine }) => content === "heart" && mine) === on;
  await shows("react", page, () => page.react(null, "heart", true), reacted(true));
  await shows("take it back", page, () => page.react(null, "heart", false), reacted(false));

  const diff = client.pullRequestDiff(row.ref);
  report("its changes arrive", await until(diff, ({ files }) => files.length > 5), {
    files: diff.get().files.length,
    first: diff.get().files[0],
    problem: diff.get().problem,
  });
  const file = diff.get().files[0];
  if (file) {
    const patch = await diff.patch(file.id);
    report("with the patch of a file", patch.ok && patch.text.includes("@@"), said(patch));
    const marked = await page.setViewed(file.path, true);
    const seen = await page.viewed();
    report("mark a file as viewed", marked.ok && seen.ok && seen.paths.includes(file.path), seen);
    const back = await page.setViewed(file.path, false);
    const unseen = await page.viewed();
    report("and not", back.ok && unseen.ok && !unseen.paths.includes(file.path), said(back));
    await shows(
      "review with a line comment",
      page,
      () =>
        page.review({
          verdict: "approve",
          text: "Good.",
          comments: [{ path: file.path, position: { kind: "added", newLine: 2 }, text: word }],
        }),
      () =>
        page.get().details?.review === "approved" &&
        threads().some(({ line, remarks }) => line === 2 && remarks[0]?.text === word),
    );
  }
  diff.close();

  const labels = await page.labels();
  report(
    "labels to choose",
    labels.ok && labels.choices.some(({ id, on }) => id === "bug" && on),
    labels,
  );
  const labelled = (on: boolean) => () => page.get().details?.labels.includes("timer") === on;
  await shows("set a label", page, () => page.setLabel("timer", true), labelled(true));
  await shows("take it off", page, () => page.setLabel("timer", false), labelled(false));
  const people = await page.reviewers();
  const jo = people.ok ? people.choices.find(({ label }) => label === "jo") : undefined;
  report("reviewers to choose", jo !== undefined, people);
  const asked = (on: boolean) => () => page.get().details?.reviewers.includes("jo") === on;
  if (jo) {
    await shows("ask for a review", page, () => page.setReviewer(jo.id, true), asked(true));
    await shows("take that back", page, () => page.setReviewer(jo.id, false), asked(false));
  }
  await shows(
    "edit the title",
    page,
    () => page.edit({ title: word }),
    ({ details }) => details?.title === word,
  );

  const other = client.pullRequest(second.ref);
  await until(other, ({ details }) => (details?.can.actions.length ?? 0) > 0);
  await shows(
    "to a draft",
    other,
    () => other.act("draft"),
    ({ details }) => details?.draft === true,
  );
  await shows(
    "ready again",
    other,
    () => other.act("ready"),
    ({ details }) => details?.draft === false,
  );
  await shows(
    "close",
    other,
    () => other.act("close"),
    ({ details }) => details?.state === "closed",
  );
  report(
    "a closed one can reopen, not merge",
    other.get().details?.can.actions.includes("reopen") === true &&
      !other.get().details?.can.actions.includes("merge"),
    other.get().details?.can.actions,
  );
  await shows(
    "reopen",
    other,
    () => other.act("reopen"),
    ({ details }) => details?.state === "open",
  );
  other.close();
  const last = client.pullRequest(third.ref);
  await until(last, ({ details }) => details?.can.actions.includes("merge") === true);
  await shows(
    "merge",
    last,
    () => last.act("merge", { mergeMethod: "squash" }),
    ({ details }) => details?.state === "merged",
  );
  last.close();
  page.close();
}

/** Checking out, a thread there and what is linked to it. */
async function links(client: T3Client) {
  const list = client.pullRequests();
  await until(list, ({ rows, loading }) => !loading && rows.length >= 5);
  const row = list.get().rows.find(({ ref }) => ref.host === "bench.test" && ref.number === 1);
  list.close();
  if (!row) return report("the fake host is there", false);
  const page = client.pullRequest(row.ref);
  await until(page, ({ details }) => details !== null);
  const taken = await page.checkOut();
  report(
    "a branch the project is on is explained",
    !taken.ok && taken.message.includes("own folder"),
    taken,
  );
  const place = { environmentId: row.ref.environmentId, projectId: row.ref.projectId };
  const repo = client.git(place);
  await until(repo, ({ branch }) => branch !== null);
  const second = await repo.pullRequestPage({ title: "Größe & Rest", text: "Zeile 1\nZeile 2" });
  report("a branch with a pull request gets no second page", !second.ok, second);
  await repo.createBranch(`own-${Date.now()}`);
  await until(repo, ({ branch }) => branch?.startsWith("own-") === true);
  const filled = await repo.pullRequestPage({ title: "Größe & Rest", text: "Zeile 1\nZeile 2" });
  // The fake host only gives files out, so the push before the page has to fail there.
  report("nothing opens before the branch is there", !filled.ok, filled);
  const away = await repo.switchTo("main");
  report("switch the project away", away.ok, said(away));
  repo.close();
  const folder = await page.checkOut();
  report("check it out", folder.ok && folder.current, folder);
  if (!folder.ok) return page.close();
  const started = await client.startThread({
    environmentId: row.ref.environmentId,
    projectId: row.ref.projectId,
    text: "Look at this.",
    model: replay("multi-turn"),
    workspace: { kind: "existing", path: folder.path, branch: folder.branch },
  });
  if (!started.ok) return report("start a thread there", false, started.message);
  const thread = client.open(started.ref);
  await until(thread, (value) => ofKind(value, "message").length > 1);
  await shows(
    "link by address",
    thread,
    () => thread.linkPullRequest(row.url),
    ({ pullRequests }) => pullRequests.length === 1,
  );
  report(
    "with its state, once T3 has read it",
    await until(thread, ({ pullRequests }) => pullRequests[0]?.checks != null),
    thread.get().pullRequests[0],
  );
  const linked = thread.get().pullRequests[0];
  report(
    "the pull request names the thread",
    await until(page, ({ threads }) =>
      threads.some(({ ref }) => ref.threadId === started.ref.threadId),
    ),
  );
  if (linked) {
    const watched = (on: boolean) => () => thread.get().pullRequests[0]?.watched === on;
    await shows("watch", thread, () => thread.watchPullRequest(linked.key, true), watched(true));
    await shows(
      "stop watching",
      thread,
      () => thread.watchPullRequest(linked.key, false),
      watched(false),
    );
    await shows(
      "unlink",
      thread,
      () => thread.unlinkPullRequest(linked.key),
      ({ pullRequests }) => pullRequests.length === 0,
    );
  }
  await shows(
    "link by number",
    thread,
    () => thread.linkPullRequest("#2"),
    ({ pullRequests }) => pullRequests[0]?.ref.number === 2,
  );
  const wrong = await thread.linkPullRequest("nonsense");
  report("nonsense is refused", !wrong.ok, said(wrong));
  await shows(
    "link an issue",
    thread,
    () => thread.linkIssue("https://bench.test/bench/project/issues/12"),
    (value) => value.issues.length === 1,
  );
  const issue = thread.get().issues[0];
  report("with its number", issue?.number === "#12", issue);
  if (issue)
    await shows(
      "unlink it",
      thread,
      () => thread.unlinkIssue(issue.key),
      (value) => value.issues.length === 0,
    );
  page.close();
  thread.close();
}

async function issues(client: T3Client) {
  const list = client.issues();
  report(
    "the list arrives",
    await until(list, ({ rows, loading }) => !loading && rows.length >= 2),
    list.get(),
  );
  const row = list.get().rows.find(({ number }) => number === "#12");
  if (!row) return list.close();
  const page: Issue = client.issue(row.ref);
  report("one opens", await until(page, ({ details }) => details !== null), page.get());
  const word = `Größe ${Date.now()}`;
  const has = (text: string) => () =>
    page.get().details?.entries.some((entry) => entry.kind === "comment" && entry.text === text) ===
    true;
  await shows("comment", page, () => page.comment(word), has(word));
  const reacted = (on: boolean) => () =>
    page.get().details?.reactions.some(({ content, mine }) => content === "rocket" && mine) === on;
  await shows("react", page, () => page.react(null, "rocket", true), reacted(true));
  await shows("take it back", page, () => page.react(null, "rocket", false), reacted(false));
  await shows(
    "edit",
    page,
    () => page.edit({ title: word }),
    ({ details }) => details?.title === word,
  );
  const choices = await page.choices();
  report(
    "labels and people to choose",
    choices.ok && choices.labels.length > 1 && choices.assignees.length > 1,
    choices,
  );
  if (choices.ok) {
    const timer = choices.labels.find(({ label }) => label === "timer")!;
    const jo = choices.assignees.find(({ label }) => label.includes("jo"))!;
    await shows(
      "set labels",
      page,
      () => page.setLabels([timer.id]),
      ({ details }) => details?.labels.join() === "timer",
    );
    await shows(
      "assign",
      page,
      () => page.setAssignees([jo.id]),
      ({ details }) => details?.assignees.length === 1,
    );
  }
  const closing = page.get().details?.can.states.find(({ open }) => !open);
  if (closing)
    await shows(
      "close",
      page,
      () => page.setState(closing.name),
      ({ details }) => details?.open === false,
    );
  const opening = page.get().details?.can.states.find(({ open }) => open);
  report(
    "both ways are offered",
    closing !== undefined && opening !== undefined,
    page.get().details?.can,
  );
  if (opening)
    await shows(
      "reopen",
      page,
      () => page.setState(opening.name),
      ({ details }) => details?.open === true,
    );
  page.close();

  const places = await client.issuePlaces();
  const place = places.ok ? places.places.find(({ host }) => host === "bench.test") : undefined;
  report("where a new one can go", place !== undefined, places);
  if (place) {
    const templates = await client.issueTemplates(place);
    report("templates", templates.ok && templates.templates[0]?.name === "Bug", templates);
    const made = await client.createIssue(place, { title: word, text: "Text", labels: ["bug"] });
    report("create", made.ok, made);
    if (made.ok) {
      const fresh = client.issue(made.ref);
      report(
        "and it opens",
        await until(fresh, ({ details }) => details?.title === word),
        fresh.get().problem,
      );
      fresh.close();
      report(
        "it is in the list",
        await until(list, ({ rows }) => rows.some(({ title }) => title === word)),
      );
    }
  }
  list.close();
}

export const forge = { pulls, links, issues };
