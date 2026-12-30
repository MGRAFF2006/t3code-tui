/** The settings T3 Code keeps on each machine, and what each project of it uses instead. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  Setting as Kept,
  SettingKind,
  Settings,
  SettingValue,
} from "../../client/areas/settings/types.ts";
import type { Host, Project } from "../../client/types.ts";
import { notAnAddress } from "../../client/areas/settings/address.ts";
import { secretSettings } from "../secrets/settings.ts";
import { mayNot } from "../rights.ts";
import { addTextGenerator } from "../providers/services.ts";
import type { App } from "../types.ts";
import { confirmed, riskOf } from "./risks.ts";
import type { Change, Refused, Scope, Setting, Source } from "./types.ts";
import { hostPlace } from "../place-name.ts";

/** One place stays open once it was looked at, so that Ctrl+K and the page show it at once. */
const opened = new WeakMap<App, Map<string, Settings>>();
function settingsOf(app: App, environmentId: EnvironmentId, project: Project | null): Settings {
  const all = opened.get(app) ?? new Map<string, Settings>();
  opened.set(app, all);
  const key = `${environmentId}:${project?.id ?? ""}`;
  const known = all.get(key);
  if (known) return known;
  const settings = app.client.settings(environmentId, project?.id);
  settings.subscribe(() => app.redraw("data"));
  all.set(key, settings);
  return settings;
}

const WRITERS: ReadonlySet<string> = new Set([
  "textGenerationModelSelection",
  "sourceControlWriterModelSelection",
]);
const isModel = (value: SettingValue): value is ModelSelection =>
  typeof value === "object" && value !== null;

/** The words of a value that is not the one in use. */
function words(kind: SettingKind, value: SettingValue): string {
  if (kind.type === "switch") return value === true ? "on" : "off";
  if (kind.type === "choice")
    return kind.choices.find((choice) => choice.value === value)?.label ?? "not set";
  if (value === null || value === "") {
    const off = ("off" in kind && kind.off) || "empty";
    return kind.type === "number" ? off.toLowerCase() : off;
  }
  if (isModel(value)) return value.model;
  return kind.type === "number" ? `${value} ${kind.unit}` : String(value);
}

function pickModel(
  app: App,
  setting: Kept,
  environmentId: EnvironmentId,
  project: Project,
  set: (value: SettingValue) => void,
): void {
  const models = app.client.modelsFor(environmentId, project.id);
  const stop = models.subscribe(() => app.redraw("data"));
  const { kind, label, value } = setting;
  const none = kind.type === "model" ? kind.off : null;
  // Only short texts can come from a service that is no agent.
  const writes = WRITERS.has(setting.id);
  let services: Awaited<ReturnType<App["client"]["generatorModels"]>> = {
    models: [],
    problems: [],
  };
  if (writes)
    void app.client.generatorModels(environmentId).then((found) => {
      services = found;
      app.redraw("data");
    });
  const isNow = (selection: ModelSelection) =>
    isModel(value) && value.model === selection.model && value.instanceId === selection.instanceId;
  app.open({
    kind: "pick",
    title: label,
    placeholder: "Type to filter models",
    empty: "No model is called that.",
    closed: stop,
    rows: (query) => {
      const typed = query.trim().toLowerCase();
      return [
        ...(none === null
          ? []
          : [{ key: "none", title: none, bold: value === null, run: () => set(null) }]),
        ...models.get().map(({ selection, label: title, providerLabel, unavailable }) => ({
          key: `${selection.instanceId}:${selection.model}`,
          title,
          note: providerLabel,
          bold: isNow(selection),
          disabled: unavailable,
          run: () => set(selection),
        })),
        ...services.models.map(({ selection, label: title, service }) => ({
          key: `${selection.instanceId}:${selection.model}`,
          title,
          note: service,
          bold: isNow(selection),
          run: () => set(selection),
        })),
        ...services.problems.map((problem) => ({
          key: problem,
          title: "Text generator",
          disabled: problem,
          run: () => {},
        })),
        ...(writes
          ? [{ key: "add", title: "Add text generator", run: () => addTextGenerator(app) }]
          : []),
      ].filter((row) =>
        `${row.title} ${"note" in row ? row.note : ""}`.toLowerCase().includes(typed),
      );
    },
  });
}

function changeOf(
  app: App,
  setting: Kept,
  environmentId: EnvironmentId,
  project: Project | null,
  {
    set,
    enter,
  }: {
    readonly set: (value: SettingValue) => Promise<string | false>;
    /** For what was typed: a refusal comes back to the line. */
    readonly enter: (value: SettingValue) => Promise<string | false | Refused>;
  },
): Change {
  const { kind, value } = setting;
  switch (kind.type) {
    case "switch":
      return { kind: "flip", to: words(kind, value !== true), set: () => set(value !== true) };
    case "choice":
      return {
        kind: "choose",
        choices: () =>
          kind.choices.map((choice) => ({
            label: choice.label,
            on: choice.value === value,
            set: () => set(choice.value),
          })),
      };
    case "model":
      return {
        kind: "open",
        run: () => {
          const some =
            project ?? app.overview().projects.find((each) => each.environmentId === environmentId);
          if (!some) app.fail("This machine has no project yet, and models are asked for one.");
          else
            pickModel(app, setting, environmentId, some, (next) => {
              void set(next).then((back) => {
                if (back !== false) app.say(`${setting.label}: ${words(kind, next)}. ${back}`);
              });
            });
        },
      };
    case "text":
      return {
        kind: "text",
        text: String(value ?? ""),
        placeholder: kind.placeholder,
        lines: kind.lines,
        // Said while the text is still there to be corrected.
        set: (text) =>
          notAnAddress(setting.id, text.trim()) ??
          enter(text.trim() === "" && value === null ? null : text),
      };
    case "number":
      return {
        kind: "text",
        text: value === null ? "" : String(value),
        placeholder: `${kind.least} to ${kind.most} ${kind.unit}${kind.off === null ? "" : `. Empty: ${kind.off.toLowerCase()}`}`,
        set: (text) => {
          const number = Number(text.trim());
          if (text.trim() === "" && kind.off !== null) return enter(null);
          if (!Number.isInteger(number) || number < kind.least || number > kind.most)
            return `Write a whole number from ${kind.least} to ${kind.most}.`;
          return enter(number);
        },
      };
  }
}

function scopeOf(app: App, host: Host, project: Project | null): Scope {
  const { environmentId } = host;
  const settings = () => settingsOf(app, environmentId, project);
  const place = project ? `${project.title} on ${host.label}` : host.label;
  /** Asks first where something is lost or allowed. `next` undefined: back to what it usually is. */
  const change = async (
    kept: Kept,
    next: SettingValue | undefined,
    typed: boolean,
  ): Promise<string | false | Refused> => {
    const { id, value, from } = kept;
    const inMachine = settingsOf(app, environmentId, null)
      .get()
      .settings.find((each) => each.id === id);
    const usual = project ? (inMachine?.value ?? null) : kept.default;
    const risk = riskOf(kept, place, next === undefined ? usual : next);
    if (risk && !(await confirmed(app, kept, place, risk))) return false;
    const isOwn = from === (project ? "project" : "machine");
    const work = () => (next === undefined ? settings().reset(id) : settings().set(id, next));
    const back = { undo: () => (isOwn ? settings().set(id, value) : settings().reset(id)) };
    const said = risk?.back ?? "^Z undoes";
    if (!typed) return (await app.act(work, back)) && said;
    const refused = await app.enter(work, back);
    return refused === null ? said : { refused };
  };
  const put = (kept: Kept, next: SettingValue | undefined) =>
    change(kept, next, false) as Promise<string | false>;
  const listed = (kept: Kept): Setting => {
    const { id, label, group, kind, value, shown, from, explanation, locked } = kept;
    const changed = from === (project ? "project" : "machine");
    const origin =
      from === "t3.json"
        ? "From the t3.json of the project."
        : project && !changed
          ? `As ${host.label} has it.`
          : "";
    return {
      id,
      group,
      name: label,
      value:
        kind.type === "switch" || value === null || value === ""
          ? words(kind, value)
          : (shown.split("\n")[0] ?? ""),
      about: [explanation, origin].filter(Boolean).join(" "),
      changed,
      usual: project ? `as ${host.label} has it` : words(kind, kept.default),
      locked: mayNot(app, environmentId, "settings:write") ?? locked,
      change: changeOf(app, kept, environmentId, project, {
        set: (next) => put(kept, next),
        enter: (next) => change(kept, next, true),
      }),
      reset: () => put(kept, undefined),
      ...(kept.testable &&
        value !== "" && {
          test: () =>
            void app
              .busy(`Sending something to ${String(value)}`, settings().test(id))
              .then((tried) => {
                if (tried.ok) app.say(tried.answer);
                else app.fail(tried.message);
              }),
        }),
    };
  };
  return {
    key: project ? `project:${environmentId}:${project.id}` : `machine:${environmentId}`,
    name: project ? project.title : host.label,
    note: project ? `project on ${host.label}` : "machine, for all who use it",
    named: project === null,
    title: () => ({
      text: "Settings",
      where: hostPlace(app, host, project ? `${project.title} on ${host.label}` : host.label),
      always: true,
    }),
    settings: () => {
      const { loading, settings: all } = settings().get();
      return [
        ...all.filter(({ scope }) => project === null || scope === "project").map(listed),
        ...(project === null && !loading ? secretSettings(app, host) : []),
      ];
    },
    problem: () => {
      const { loading, problem } = settings().get();
      return problem ?? (loading ? `Asking ${host.label}.` : null);
    },
  };
}

/** Machines that are connected, then their projects. */
export const machineSource: Source = (app) => {
  const { hosts, projects } = app.overview();
  const here = hosts.filter(({ phase }) => phase === "connected");
  return [
    ...here.map((host) => scopeOf(app, host, null)),
    ...here.flatMap((host) =>
      projects
        .filter(({ environmentId, scratch }) => environmentId === host.environmentId && !scratch)
        .map((project) => scopeOf(app, host, project)),
    ),
  ];
};
