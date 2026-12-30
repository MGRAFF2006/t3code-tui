/** Issues of the projects' own trackers, through the accounts of their machines. */
import { issueOrder, issueSearchQuery } from "@t3tools/client-runtime/issue-list";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type IssueComment, IssueTrackerKind } from "@t3tools/contracts/issue";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker, ask, askQuery } from "../../ask.ts";
import { done, errorSentence, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import { openLists, openPagedList } from "../paged-list.ts";
import { issueDetails, issueRow } from "./rows.ts";
import type { Issue, IssueArea, IssuePlace, IssueRef, IssueSearch, IssueState } from "./types.ts";

const PAGE = 50;
const UNREADABLE = "This issue could not be read.";
const NOT_DONE = "The tracker did not do this.";

const referenceOf = ({ projectId, tracker, host, scope, key }: IssueRef) => ({
  projectId,
  tracker: IssueTrackerKind.make(tracker),
  host,
  scope,
  key,
});
const scopeOf = ({ projectId, tracker, host, scope }: IssuePlace) => ({
  projectId,
  tracker: IssueTrackerKind.make(tracker),
  host,
  scope,
});

export function createIssues(services: Asker): IssueArea {
  const { atoms, registry, hostLabel } = services;
  const { issues } = atoms;
  const lists = openLists();
  const change = async (work: ReturnType<typeof act>) => {
    const result = await work;
    if (result.ok) lists.reread();
    return result;
  };

  const issue = (ref: IssueRef): Issue => {
    const { environmentId } = ref;
    const reference = referenceOf(ref);
    const target = { environmentId, input: reference };
    const detailAtom = issues.detail(target);
    const threadsAtom = issues.linkedThreads(target);
    const earlierAtom = Atom.make<{
      readonly comments: ReadonlyArray<IssueComment>;
      readonly cursor: string | null;
    } | null>(null).pipe(Atom.keepAlive);
    const viewAtom = Atom.make((get) => {
      const detail = get(detailAtom);
      return {
        detail: Option.getOrNull(AsyncResult.value(detail)),
        earlier: get(earlierAtom),
        threads: Option.getOrNull(AsyncResult.value(get(threadsAtom)))?.threads ?? [],
        failed: detail._tag === "Failure" ? detail.cause : null,
        waiting: detail.waiting,
      };
    });
    const state = createSignal<IssueState>({
      ref,
      loading: true,
      problem: null,
      details: null,
      threads: [],
    });
    const show = () => {
      const { detail, earlier, threads, failed, waiting } = registry.get(viewAtom);
      state.set(
        keep(state.get(), {
          ref,
          loading: detail === null && failed === null ? true : waiting,
          problem: failed
            ? errorSentence(Cause.squash(failed), hostLabel(environmentId), UNREADABLE)
            : null,
          details: detail && issueDetails(detail, environmentId, earlier),
          threads: threads
            .filter(({ archivedAt }) => archivedAt === null)
            .map(({ id, title, settled }) => ({
              ref: { environmentId, threadId: id },
              title,
              settled,
            })),
        }),
      );
    };
    const stop = registry.subscribe(viewAtom, () => queueMicrotask(show), { immediate: true });
    show();
    const detail = () => registry.get(viewAtom).detail;

    return {
      get: state.get,
      subscribe: state.subscribe,
      loadEarlier: async () => {
        const { earlier, detail: now } = registry.get(viewAtom);
        const cursor = earlier ? earlier.cursor : (now?.commentsCursor ?? null);
        if (cursor === null) return done;
        const page = await ask(
          services,
          issues.comments,
          environmentId,
          { ...reference, cursor },
          "Earlier comments could not be loaded.",
        );
        if (!page.ok) return page;
        registry.set(earlierAtom, {
          comments: [...page.value.comments, ...(earlier?.comments ?? [])],
          cursor: page.value.nextCursor,
        });
        return done;
      },
      comment: (text, audience) =>
        text.trim() === ""
          ? Promise.resolve(failure("Write a comment first."))
          : act(
              services,
              issues.comment,
              environmentId,
              { ...reference, body: text, ...(audience ? { audience } : {}) },
              NOT_DONE,
            ),
      edit: ({ title, text }) =>
        title?.trim() === ""
          ? Promise.resolve(failure("A title cannot be empty."))
          : change(
              act(
                services,
                issues.update,
                environmentId,
                {
                  ...reference,
                  ...(title === undefined ? {} : { title: title.trim() }),
                  ...(text === undefined ? {} : { body: text }),
                },
                NOT_DONE,
              ),
            ),
      setState: (name) =>
        change(
          act(services, issues.setState, environmentId, { ...reference, state: name }, NOT_DONE),
        ),
      react: (comment, content, reacted) =>
        act(
          services,
          issues.react,
          environmentId,
          {
            ...reference,
            content,
            reacted,
            ...(comment === null ? {} : { subjectId: comment }),
          },
          NOT_DONE,
        ),
      choices: async () => {
        const { key: _key, ...scope } = reference;
        const found = await askQuery(
          services,
          issues.candidates({ environmentId, input: scope }),
          environmentId,
          "The labels and people could not be read.",
        );
        if (!found.ok) return found;
        const labels = new Set(detail()?.labels.map(({ name }) => name));
        const assignees = new Set(detail()?.assignees.map(({ login }) => login));
        return {
          ok: true,
          labels: found.value.labels.map(({ name, description }) => ({
            id: name,
            label: name,
            detail: description,
            on: labels.has(name),
          })),
          assignees: found.value.assignees.map(({ id, login, name }) => ({
            id,
            label: login,
            detail: name,
            on: assignees.has(login),
          })),
        };
      },
      setLabels: (ids) =>
        change(
          act(services, issues.update, environmentId, { ...reference, labels: ids }, NOT_DONE),
        ),
      setAssignees: (ids) =>
        change(
          act(services, issues.update, environmentId, { ...reference, assignees: ids }, NOT_DONE),
        ),
      refresh: () => {
        issues.oweDetailRefresh(registry, detailAtom);
        registry.refresh(detailAtom);
        registry.refresh(threadsAtom);
      },
      close: stop,
    };
  };

  return {
    issue,
    issues: (first = {}) => {
      const start: IssueSearch = {
        state: "open",
        involvement: "all",
        query: "",
        sort: "updated",
        ...first,
      };
      return lists.track(
        openPagedList({
          services,
          start,
          unreadable: "The issues could not be read.",
          query: issues.list,
          targets: (_get, { state, involvement, query, sort }, connected) => {
            const text = issueSearchQuery(query);
            return connected.map((environmentId) => ({
              environmentId,
              input: { state, involvement, sort, limit: PAGE, ...(text ? { query: text } : {}) },
            }));
          },
          rows: (pages, { sort }) => {
            const order = issueOrder(sort);
            // The same repository on two machines brings every issue twice. The first page is the freshest.
            const known = new Map(
              pages
                .toReversed()
                .flatMap(([environmentId, { entries }]) =>
                  entries.map((entry) => [entry.url, { entry, environmentId }] as const),
                ),
            );
            return [...known.values()]
              .toSorted((left, right) => order(left.entry, right.entry))
              .map(({ entry, environmentId }) => issueRow(entry, environmentId));
          },
        }),
      );
    },
    issuePlaces: async () => {
      const connected = [
        ...enabledEnvironmentIds(registry.get(atoms.catalog.catalogValueAtom)),
      ].filter((id) => registry.get(atoms.presentations.connectionPhaseAtom(id)) === "connected");
      const titles = new Map(
        registry
          .get(atoms.projects.projectsAtom)
          .map((project) => [`${project.environmentId}:${project.id}`, project.title]),
      );
      const answers = await Promise.all(
        connected.map(async (environmentId: EnvironmentId) => ({
          environmentId,
          answer: await askQuery(
            services,
            issues.list({
              environmentId,
              input: { state: "open", involvement: "all", sort: "updated", limit: PAGE },
            }),
            environmentId,
            "The issue trackers could not be read.",
          ),
        })),
      );
      const places = answers.flatMap(({ environmentId, answer }): ReadonlyArray<IssuePlace> =>
        answer.ok
          ? (answer.value.scopes ?? []).flatMap(({ projectId, tracker, host, scope }) => {
              const summary = answer.value.trackers.find(
                (candidate) => candidate.tracker === tracker && candidate.host === host,
              );
              return summary?.capabilities?.create === true && host !== undefined
                ? [
                    {
                      environmentId,
                      projectId,
                      projectTitle: titles.get(`${environmentId}:${projectId}`) ?? "",
                      tracker,
                      host,
                      scope,
                    },
                  ]
                : [];
            })
          : [],
      );
      const failed = answers.find(({ answer }) => !answer.ok)?.answer;
      return places.length === 0 && failed && !failed.ok ? failed : { ok: true, places };
    },
    issueTemplates: async (place) => {
      const { environmentId } = place;
      const found = await askQuery(
        services,
        issues.templates({ environmentId, input: scopeOf(place) }),
        environmentId,
        "The templates could not be read.",
      );
      return found.ok
        ? {
            ok: true,
            blank: found.value.blankIssuesEnabled,
            templates: found.value.templates.map(({ name, about, title, body, labels }) => ({
              name,
              about,
              title,
              text: body,
              labels,
            })),
          }
        : found;
    },
    createIssue: async (place, { title, text, labels }) => {
      const { environmentId } = place;
      if (title.trim() === "") return failure("An issue needs a title.");
      const made = await ask(
        services,
        issues.create,
        environmentId,
        { ...scopeOf(place), title: title.trim(), body: text, labels, assignees: [] },
        NOT_DONE,
      );
      if (made.ok) lists.reread();
      return made.ok
        ? {
            ok: true,
            url: made.value.url,
            ref: {
              environmentId,
              projectId: place.projectId,
              tracker: place.tracker,
              host: place.host,
              scope: place.scope,
              key: made.value.key,
            },
          }
        : made;
    },
  };
}
