/** The runs of the workflows of each machine, those that need the person first. */
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Host } from "../../client/types.ts";
import { age, count } from "../format.ts";
import { createMachineList } from "../machine-list.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { type Run, runIcon } from "./acts.ts";
import type { DefinitionFile } from "../../client/areas/workflows/definitions.ts";
import {
  cannotSave,
  type Definitions,
  editDefinitions,
  problemWords,
  textsOf,
} from "./definitions.ts";
import { workflowsOf } from "./known.ts";
import { exampleLines } from "./example.ts";
import { createRunPage } from "./run-page.ts";

export interface WorkflowsPage extends Page {
  readonly run: () => Run | null;
  /** The marked file that defines workflows. */
  readonly file: () => DefinitionFile | null;
  readonly host: () => Host | null;
  readonly create: () => void;
  readonly remove: () => void;
  readonly hasUnsaved: () => boolean;
  readonly dropText: () => void;
}

interface Files {
  readonly host: Host;
  readonly files: ReadonlyArray<DefinitionFile>;
  readonly folder: string;
  /** Another one can be added. */
  readonly open: boolean;
}

export function createWorkflowsPage(app: App): WorkflowsPage {
  const keyOf = ({ host, run }: Run) => `${host.environmentId}:${run.id}`;
  const rowOf = (each: Run): Item => {
    const { run } = each;
    return {
      kind: "row",
      key: keyOf(each),
      icon: runIcon(run),
      title: run.title || run.workflow,
      tone: run.needsYou ? "loud" : run.endedAt === null ? "normal" : "quiet",
      columns: [
        quiet(run.title === "" ? "" : run.workflow),
        quiet(age(run.updatedAt, app.clock.now())),
      ],
    };
  };
  const known = new Map<string, Files>();
  /** What the server last said about the files it loaded. When that changes they are read again. */
  const seen = new Map<string, string>();
  let closed = false;
  const load = (host: Host) =>
    void app.client.workflowDefinitions(host.environmentId).then((found) => {
      if (closed) return;
      // Why it cannot be read stands above the runs already: workflows are off, or this T3 has none.
      if (found.ok)
        known.set(host.environmentId, {
          host,
          files: found.files,
          folder: found.folder,
          open: !found.single,
        });
      else known.delete(host.environmentId);
      app.redraw("data");
    });
  const definitionsOf = (host: Host): Definitions => editDefinitions(app, host, () => load(host));
  const follow = (host: Host) => {
    const { workflows, definitionProblem, loading } = workflowsOf(app, host.environmentId).get();
    if (loading) return;
    const now = JSON.stringify([workflows, definitionProblem]);
    if (seen.get(host.environmentId) === now) return;
    seen.set(host.environmentId, now);
    load(host);
  };
  const fileItems = (host: Host): ReadonlyArray<Item> => {
    const all = known.get(host.environmentId);
    if (!all) return [];
    const texts = textsOf(app, host);
    return [
      { kind: "heading", text: "Files: T3 runs the code of every file in this folder" },
      ...all.files.map(({ name, workflows, problems }): Item => ({
        kind: "row",
        key: `${host.environmentId}:file:${name}`,
        icon: problems.length > 0 ? icon("failed") : null,
        title: name,
        tone: "normal",
        columns: [
          problems.length > 0
            ? inked("does not load", "failed")
            : texts.has(name)
              ? inked("not saved yet", "woke")
              : quiet(""),
          quiet(workflows.join(", ") || "no workflow"),
        ],
      })),
      ...(all.open
        ? [
            {
              kind: "row" as const,
              key: `${host.environmentId}:new`,
              icon: null,
              title: "New workflow",
              tone: "quiet" as const,
              columns: [],
            },
          ]
        : []),
    ];
  };
  const fileAt = () => {
    for (const { host, files, folder } of known.values()) {
      const file = files.find(({ name }) => `${host.environmentId}:file:${name}` === list.mark());
      if (file) return { host, file, folder };
    }
    return null;
  };
  /** Where a workflow of the list is written. */
  const fileOf = (host: Host, workflow: string) =>
    known
      .get(host.environmentId)
      ?.files.find(({ workflows }) =>
        workflows.some((each) => each.replace(/@\d+$/u, "") === workflow),
      );
  const list = createMachineList(app, {
    id: "workflows",
    entries: (host) => {
      follow(host);
      const now = workflowsOf(app, host.environmentId).get();
      const { loading, problem, unavailable, definitionProblem, workflows } = now;
      const missing = problem ?? unavailable ?? (loading ? "asking" : null);
      return {
        words:
          missing ??
          (definitionProblem === null
            ? null
            : `the file with the workflows has a mistake. ${definitionProblem}`),
        items: [
          ...now.runs.map((run) => rowOf({ host, run })),
          ...(workflows.length > 0
            ? [
                { kind: "heading" as const, text: "What starts them" },
                ...workflows.map(({ name, triggers }) => ({
                  kind: "row" as const,
                  key: `${host.environmentId}:workflow:${name}`,
                  icon: null,
                  title: name,
                  tone: "quiet" as const,
                  columns: [quiet(""), quiet(triggers.join(", ") || "only a person")],
                })),
              ]
            : []),
          ...fileItems(host),
        ],
      };
    },
    enter: () => enter(),
  });
  const all = (): ReadonlyArray<Run> =>
    list.hosts().flatMap((host) =>
      workflowsOf(app, host.environmentId)
        .get()
        .runs.map((run) => ({ host, run })),
    );
  const run = () => all().find((each) => keyOf(each) === list.mark()) ?? null;
  /** They are switched on somewhere, and nobody has written one yet. */
  const isNew = () => {
    const states = list.hosts().map((host) => workflowsOf(app, host.environmentId).get());
    list.hosts().forEach(follow);
    const isEmpty =
      states.every(({ runs, workflows }) => runs.length + workflows.length === 0) &&
      [...known.values()].every(({ files }) => files.length === 0);
    return (
      isEmpty &&
      states.some(
        ({ loading, problem, unavailable, definitionProblem }) =>
          !loading && problem === null && unavailable === null && definitionProblem === null,
      )
    );
  };
  const enter = () => {
    const now = run();
    if (now) {
      app.push(createRunPage(app, now));
      return;
    }
    if (isNew()) {
      page.create();
      return;
    }
    const marked = fileAt();
    if (marked) {
      void definitionsOf(marked.host).edit(marked.file.name);
      return;
    }
    for (const host of list.hosts()) {
      if (list.mark() === `${host.environmentId}:new`) definitionsOf(host).create();
      const prefix = `${host.environmentId}:workflow:`;
      const file = list.mark()?.startsWith(prefix)
        ? fileOf(host, list.mark()!.slice(prefix.length))
        : undefined;
      if (file) void definitionsOf(host).edit(file.name);
    }
  };

  const page: WorkflowsPage = {
    key: "workflows",
    run,
    file: () => fileAt()?.file ?? null,
    host: () => fileAt()?.host ?? null,
    create: () => {
      const [first, ...others] = list.hosts();
      const at = fileAt()?.host ?? run()?.host;
      if (at ?? (others.length === 0 && first)) definitionsOf(at ?? first!).create();
      else
        app.open({
          kind: "pick",
          title: "A new workflow on",
          placeholder: "A machine",
          rows: (query) =>
            list
              .hosts()
              .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
              .map((host) => ({
                key: host.environmentId,
                title: host.label,
                run: () => definitionsOf(host).create(),
              })),
        });
    },
    hasUnsaved: () => {
      const marked = fileAt();
      return marked !== null && textsOf(app, marked.host).has(marked.file.name);
    },
    dropText: () => {
      const marked = fileAt();
      if (marked) definitionsOf(marked.host).drop(marked.file.name);
    },
    remove: () => {
      const marked = fileAt();
      if (marked) definitionsOf(marked.host).remove(marked.file);
    },
    title: () => ({ text: "Workflows", ...list.where() }),
    places: () => ["workflows", "read"],
    marked: () => [...(run() ? ["run"] : []), ...(fileAt() ? ["definition"] : []), "workflows"],
    hints: (): ReadonlyArray<HintEntry> => {
      const now = run();
      return [
        "page.step",
        {
          id: "page.enter",
          label: now ? "open" : isNew() || list.mark()?.endsWith(":new") ? "write one" : "edit",
        },
        "workflow.remove",
        ...(now && now.run.questions.length > 0 ? ["run.answer"] : []),
        "app.menu",
        "page.back",
      ];
    },
    status: () => {
      const runs = all();
      const older = list
        .hosts()
        .reduce((sum, host) => sum + workflowsOf(app, host.environmentId).get().unlisted, 0);
      const calls = runs.filter((each) => each.run.needsYou).length;
      return {
        left: [
          ...(calls > 0 ? [inked(`${calls} ${calls === 1 ? "waits" : "wait"}`, "needs")] : []),
          ...(older > 0
            ? [quiet(`${calls > 0 ? ", " : ""}${older} older ones too, in T3's apps`)]
            : []),
        ],
        right: runs.length > 0 ? [quiet(count(runs.length, "run"))] : [],
      };
    },
    body: (surface, view) => {
      if (!isNew()) return list.body(surface, view);
      exampleLines(list.where().where ?? "a machine", surface.width)
        .slice(0, surface.height)
        .forEach((line, y) => surface.line(y, line));
      surface.selectable({ x: 0, y: 0, width: surface.width, height: surface.height });
      return { above: 0, below: 0 };
    },
    moves: list.moves,
    close: () => {
      closed = true;
    },
    foot: () => {
      const now = run()?.run;
      const marked = fileAt();
      if (marked) {
        const { host, file, folder } = marked;
        const locked = cannotSave(app, host);
        const [problem] = file.problems;
        if (problem) return [inked(problemWords(problem), "failed")];
        if (textsOf(app, host).has(file.name))
          return [inked("Your text is not saved yet. Enter goes on with it.", "woke")];
        return [{ text: `${folder}/${file.name}` }, quiet(locked === null ? "" : `   ${locked}`)];
      }
      if (!now) return [];
      const steps = `   ${count(now.done, "step")} done${now.failed > 0 ? `, ${now.failed} failed` : ""}`;
      return [{ text: now.result ?? now.stage }, quiet(steps)];
    },
  };
  return page;
}
