import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Project, Result, ThreadRef } from "../../types.ts";
import type {
  Issue,
  IssueArea,
  IssueDetails,
  IssueListView,
  IssueRow,
  IssueState,
  LinkedIssue,
} from "./types.ts";

const HOUR = 3_600_000;
const ME = "humunkulud";
const LABELS = ["bug", "timer", "wish"];
const ok: Result = { ok: true };

export interface FakeIssues extends IssueArea {
  readonly linked: (url: string) => LinkedIssue | null;
}

export function fakeIssues(
  simulation: Simulation,
  project: Project,
  now: number,
  thread: ThreadRef,
): FakeIssues {
  const row = (number: number, title: string, rest: Partial<IssueRow> = {}): IssueRow => ({
    key: `github.com/humunkulud/scoreboard#${number}`,
    ref: {
      environmentId: project.environmentId,
      projectId: project.id,
      tracker: "github",
      host: "github.com",
      scope: "humunkulud/scoreboard",
      key: String(number),
    },
    number: `#${number}`,
    title,
    url: `https://github.com/humunkulud/scoreboard/issues/${number}`,
    author: "trainer-jo",
    projectTitle: project.title,
    open: true,
    state: "Open",
    assignees: [],
    labels: [],
    comments: 0,
    updatedAt: now - number * HOUR,
    ...rest,
  });
  let rows: ReadonlyArray<IssueRow> = [
    row(12, "Golden score verliert Sekunden", {
      labels: ["bug", "timer"],
      assignees: [ME],
      comments: 1,
    }),
    row(19, "Größere Schrift für die Halle", { labels: ["wish"] }),
    row(7, "Tastatur für den Kampfrichtertisch", { open: false, state: "Completed", author: ME }),
  ];
  const changed = new Set<() => void>();
  const open = new Map<string, Source<IssueState>>();
  let count = 0;

  const detailsOf = (entry: IssueRow): IssueDetails => ({
    ...entry,
    text: "Beim Turnier am Samstag lief die Zeit nach jeder Pause eine Sekunde zu schnell ab.",
    createdAt: entry.updatedAt - 20 * HOUR,
    reactions: [],
    entries: [
      ...(entry.comments > 0
        ? [
            {
              kind: "comment" as const,
              id: "ic1",
              author: ME,
              text: "I can see it too, twelve pauses cost ten seconds.",
              at: entry.updatedAt - 2 * HOUR,
              internal: false,
              reactions: [],
            },
          ]
        : []),
      {
        kind: "event",
        id: "ie1",
        author: "trainer-jo",
        text: "added the bug label",
        at: entry.updatedAt - HOUR,
      },
    ],
    hasEarlier: false,
    pullRequests:
      entry.ref.key === "12"
        ? [
            {
              repository: "humunkulud/scoreboard",
              number: 41,
              title: "fix(timer): keep the exact rest",
              url: "https://github.com/humunkulud/scoreboard/pull/41",
              state: "open",
              closesIssue: true,
            },
          ]
        : [],
    can: {
      blocked: null,
      comment: true,
      edit: true,
      labels: true,
      assignees: true,
      react: true,
      states: entry.open
        ? [
            { name: "Completed", open: false },
            { name: "Not planned", open: false },
          ]
        : [{ name: "Open", open: true }],
      internalComments: false,
    },
  });

  const issue = (ref: IssueRow["ref"]): Issue => {
    const found = rows.find((entry) => entry.ref.key === ref.key);
    const key = found?.key ?? "";
    const state =
      open.get(key) ??
      createSignal<IssueState>({
        ref,
        loading: false,
        problem: found ? null : "This issue could not be read.",
        details: found ? detailsOf(found) : null,
        threads:
          ref.key === "12"
            ? [{ ref: thread, title: "Golden score timer drifts after a pause", settled: false }]
            : [],
      });
    open.set(key, state);
    const act = (
      action: string,
      work: (before: IssueDetails) => Partial<IssueDetails> | string,
    ): Promise<Result> =>
      simulation.act(`issues.${action}`, ref.environmentId, () => {
        const before = state.get().details;
        if (!before) return fail("This issue could not be read.");
        const patch = work(before);
        if (typeof patch === "string") return fail(patch);
        const details = { ...before, ...patch };
        state.set({ ...state.get(), details });
        rows = rows.map((entry) =>
          entry.key === key
            ? {
                ...entry,
                title: details.title,
                open: details.open,
                state: details.state,
                labels: details.labels,
                assignees: details.assignees,
              }
            : entry,
        );
        for (const listener of changed) listener();
        return ok;
      });
    return {
      get: state.get,
      subscribe: state.subscribe,
      loadEarlier: async () => ok,
      comment: (text) =>
        act("comment", ({ entries }) => {
          if (text.trim() === "") return "Write a comment first.";
          count += 1;
          return {
            entries: [
              ...entries,
              {
                kind: "comment",
                id: `mine-${count}`,
                author: ME,
                text,
                at: now,
                internal: false,
                reactions: [],
              },
            ],
          };
        }),
      edit: ({ title, text }) =>
        act("edit", () => ({
          ...(title === undefined ? {} : { title }),
          ...(text === undefined ? {} : { text }),
        })),
      setState: (name) =>
        act("setState", ({ can }) => {
          const next = can.states.find((entry) => entry.name === name);
          return next
            ? {
                state: next.name,
                open: next.open,
                can: {
                  ...can,
                  states: next.open
                    ? [{ name: "Completed", open: false }]
                    : [{ name: "Open", open: true }],
                },
              }
            : "The issue cannot go there.";
        }),
      react: (comment, content, on) =>
        act("react", () =>
          comment === null ? { reactions: on ? [{ content, count: 1, mine: true }] : [] } : {},
        ),
      choices: () =>
        simulation.act("issues.choices", ref.environmentId, () => ({
          ok: true as const,
          labels: LABELS.map((label) => ({
            id: label,
            label,
            detail: null,
            on: state.get().details?.labels.includes(label) === true,
          })),
          assignees: [ME, "trainer-jo"].map((login) => ({
            id: login,
            label: login,
            detail: null,
            on: state.get().details?.assignees.includes(login) === true,
          })),
        })),
      setLabels: (labels) => act("setLabels", () => ({ labels })),
      setAssignees: (assignees) => act("setAssignees", () => ({ assignees })),
      refresh: () => {},
      close: () => {},
    };
  };

  return {
    issue,
    linked: (url) => {
      const found = rows.find((entry) => entry.url === url.trim());
      return found
        ? {
            key: found.key,
            ref: found.ref,
            number: found.number,
            title: found.title,
            url: found.url,
          }
        : null;
    },
    issues: (first = {}) => {
      const state = createSignal<IssueListView>({
        search: { state: "open", involvement: "all", query: "", sort: "updated", ...first },
        rows: [],
        loading: true,
        more: false,
        problem: null,
        failures: [],
      });
      const load = () => {
        const { search } = state.get();
        state.set({ ...state.get(), loading: true });
        void simulation
          .act("issues.list", null, () => null)
          .then((failed) => {
            if (state.get().search !== search) return;
            const words = search.query.trim().toLowerCase();
            state.set({
              ...state.get(),
              loading: false,
              problem: failed?.message ?? null,
              rows: failed
                ? state.get().rows
                : rows.filter(
                    (entry) =>
                      (search.state === "all" || entry.open === (search.state === "open")) &&
                      (search.involvement !== "assigned" || entry.assignees.includes(ME)) &&
                      (search.involvement !== "authored" || entry.author === ME) &&
                      `${entry.number} ${entry.title} ${entry.labels.join(" ")}`
                        .toLowerCase()
                        .includes(words),
                  ),
            });
          });
      };
      changed.add(load);
      load();
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (search) => {
          state.set({ ...state.get(), search: { ...state.get().search, ...search } });
          load();
        },
        loadMore: () => simulation.act("issues.more", null, () => ok),
        refresh: load,
        close: () => void changed.delete(load),
      };
    },
    issuePlaces: () =>
      simulation.act("issues.places", null, () => ({
        ok: true as const,
        places: [
          {
            environmentId: project.environmentId,
            projectId: project.id,
            projectTitle: project.title,
            tracker: "github",
            host: "github.com",
            scope: "humunkulud/scoreboard",
          },
        ],
      })),
    issueTemplates: ({ environmentId }) =>
      simulation.act("issues.templates", environmentId, () => ({
        ok: true as const,
        blank: true,
        templates: [
          {
            name: "Fehler",
            about: "Something on the scoreboard is wrong",
            title: "",
            text: "**Was ist passiert?**\n\n**Was hast du erwartet?**\n",
            labels: ["bug"],
          },
        ],
      })),
    createIssue: ({ environmentId }, { title, labels }) =>
      simulation.act("issues.create", environmentId, () => {
        if (title.trim() === "") return fail("An issue needs a title.");
        const made = row(44 + rows.length, title.trim(), { author: ME, labels, updatedAt: now });
        rows = [made, ...rows];
        for (const listener of changed) listener();
        return { ok: true as const, ref: made.ref, url: made.url };
      }),
  };
}
