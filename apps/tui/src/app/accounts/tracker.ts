/** An account of an issue tracker: whose it is, and which of its teams each project reads. */
import type { TrackerAccount } from "../../client/areas/trackers/types.ts";
import type { Host, Project } from "../../client/types.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { browse } from "../browse.ts";
import { confirmed, SILENT } from "../confirm.ts";
import { count } from "../format.ts";
import { connectedHosts } from "../machine-list.ts";
import { createSettingsPage } from "../preferences/page.ts";
import type { Owner, Scope, Setting } from "../preferences/types.ts";
import { halfForm, startOver } from "../half-written.ts";
import { DOTS } from "../secrets/ask.ts";
import type { App } from "../types.ts";
import { projectsOn, trackerName, trackersOn } from "./known.ts";
import { hostPlace } from "../place-name.ts";

const inFew = (parts: ReadonlyArray<string>) => parts.join(", ");

/** What it needs, then the key. A refused key leaves everything else as it was typed. */
export function connectTracker(app: App, at: Host, one: TrackerAccount, another = false): void {
  const live = trackersOn(app, at.environmentId);
  const { locked } = live.get();
  if (locked !== null) {
    app.fail(locked);
    return;
  }
  const { name, keyName, keyPage, fields } = one;
  const half = halfForm<Record<string, string>>(
    app,
    `tracker:${at.environmentId}:${one.id}${another ? ":another" : ""}`,
    Object.fromEntries(fields.map(({ key, value }) => [key, another ? "" : value])),
  );
  let key = "";
  const names = Math.max(
    16,
    ...[keyName, ...fields.map(({ label }) => label)].map((each) => each.length + 2),
  );
  const connect = async () => {
    const missing = fields.find((field) => !half.get()[field.key]);
    if (missing || key === "") {
      app.fail(`${missing?.label ?? keyName} is still missing.`);
      return;
    }
    const login = { key, fields: half.get(), ...(another && { another }) };
    const result = await app.busy(`Asking ${name}`, live.connect(one.id, login));
    if (!result.ok) {
      // Everything stays in the form, the key hidden, so that only what was wrong has to be typed again.
      app.fail(result.message);
      return;
    }
    key = "";
    half.clear();
    app.closeSheets();
    app.say(`${name} is connected. Choose what each project reads.`);
    const known = live.get().accounts.filter((each) => each.name === name);
    const next = another ? known.at(-1) : known.find(({ id }) => id === one.id);
    // Whoever connects from the page of the account is there already.
    if (next && (another || !app.page().places().includes("settings")))
      openTracker(app, at, next.id);
  };
  app.open({
    kind: "form",
    title: another ? `Another account of ${name}` : `Connect ${name}`,
    closed: () => {
      key = "";
    },
    rows: () => [
      ...fields.map((field) => ({
        ...formRow(field.key, field.label, half.get()[field.key] || "not written yet", "", names),
        writes: true,
        run: () =>
          app.open({
            kind: "ask",
            title: `${field.label} for ${name}`,
            text: half.get()[field.key] ?? "",
            placeholder: field.example ?? field.label,
            enter: "keep",
            run: (typed) => {
              half.set({ [field.key]: typed.trim() });
              app.redraw();
              return null;
            },
          }),
      })),
      {
        ...formRow("key", keyName, key === "" ? "not typed yet" : DOTS, "", names),
        writes: true,
        run: () =>
          app.open({
            kind: "ask",
            title: `${keyName} of ${name}`,
            about: `It is kept on ${at.label} and never shown again.`,
            placeholder: "Type or paste it",
            secret: true,
            enter: "keep",
            run: (typed) => {
              if (typed.trim() === "") return "Something has to stand here.";
              key = typed.trim();
              app.redraw();
              return null;
            },
          }),
      },
      ...(keyPage === null
        ? []
        : [
            {
              ...formRow("make", "Make one", "opens its page in the browser", "", names),
              run: () => browse(app, keyPage, "Come back here with the key."),
            },
          ]),
      ...startOver(app, half),
      { ...formAction("connect", "Connect"), run: () => void connect() },
    ],
  });
}

/** Ticks for the parts. The first one ticked gets the issues that agents write. */
function chooseParts(app: App, at: Host, one: TrackerAccount, project: Project): void {
  const live = trackersOn(app, at.environmentId);
  const other = live
    .get()
    .accounts.find(
      ({ id, projects }) =>
        id !== one.id && projects.some(({ projectId }) => projectId === project.id),
    );
  const before = one.projects.find(({ projectId }) => projectId === project.id)?.parts ?? [];
  const old = other?.projects.find(({ projectId }) => projectId === project.id)?.parts ?? [];
  let ticked = [...before];
  const save = () =>
    void app.act(() => live.bind(one.id, project.id, ticked), {
      say:
        ticked.length === 0
          ? `${project.title} reads no issues from ${trackerName(one)}.`
          : `${project.title} reads ${inFew(ticked)}.`,
      undo: () =>
        other ? live.bind(other.id, project.id, old) : live.bind(one.id, project.id, before),
    });
  const warning = () =>
    other && ticked.length > 0 ? `it stops reading from ${trackerName(other)}` : undefined;
  app.open({
    kind: "pick",
    title: `What ${project.title} reads from ${trackerName(one)}`,
    placeholder: `A ${one.partName}`,
    empty: `This account has no ${one.partName}s.`,
    enter: "tick",
    rows: (query) => [
      ...one.parts
        .filter(({ key, name }) =>
          `${key} ${name}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map(({ key, name }) => {
          const at = ticked.indexOf(key);
          return {
            key,
            before: [{ text: at < 0 ? "  " : `${SYMBOLS.done} ` }],
            title: `${key}  ${name}`,
            note: at === 0 ? "gets the issues of agents" : undefined,
            keep: true,
            run: () => {
              ticked = at < 0 ? [...ticked, key] : ticked.filter((each) => each !== key);
              app.redraw();
            },
          };
        }),
      {
        before: [{ text: "  " }],
        ...formAction("save", ticked.length === 0 ? "Read nothing" : `Read ${inFew(ticked)}`),
        note: warning(),
        enter: "keep it",
        run: save,
      },
    ],
  });
}

function settingsOfTracker(app: App, at: Host, one: TrackerAccount): ReadonlyArray<Setting> {
  const live = trackersOn(app, at.environmentId);
  const { accounts, locked } = live.get();
  const own = trackerName(one);
  const titleOf = (id: string) => projectsOn(app, at).find((project) => project.id === id)?.title;
  const disconnect = () => {
    const names = one.projects.flatMap(({ projectId }) => titleOf(projectId) ?? []);
    confirmed(
      app,
      `Disconnect ${own}?`,
      `${
        names.length === 0
          ? "No project reads from it."
          : `${names.join(", ")} ${names.length === 1 ? "reads" : "read"} no issues from ${one.name} any more.`
      } Nothing is deleted there.`,
      "Disconnect it",
      () => {
        const page = app.page();
        void app
          .act(() => live.disconnect(one.id), {
            say: `${own} is disconnected.`,
            busy: `Disconnecting ${own}`,
          })
          .then((ok) => {
            if (ok) app.leave(page);
          });
      },
    );
    return SILENT;
  };
  const away = { changed: true, usual: "", away: "disconnect", reset: disconnect, locked } as const;
  return [
    {
      ...away,
      id: "who",
      group: "Account",
      name: "Signed in as",
      value:
        one.state === "rejected"
          ? "key refused"
          : [one.account, one.workspace].filter(Boolean).join(", "),
      about: one.line,
      enter: "new key",
      change: { kind: "open", run: () => connectTracker(app, at, one) },
    },
    ...(one.takesAnother
      ? [
          {
            ...away,
            id: "another",
            group: "Account",
            name: "Another account",
            value: "",
            about: `${one.name} can be connected with several accounts at once.`,
            enter: "connect one",
            change: { kind: "open" as const, run: () => connectTracker(app, at, one, true) },
          },
        ]
      : []),
    ...projectsOn(app, at).map((project): Setting => {
      const partsIn = (each: TrackerAccount) =>
        each.projects.find(({ projectId }) => projectId === project.id)?.parts ?? [];
      const parts = partsIn(one);
      const other = accounts.find((each) => each !== one && partsIn(each).length > 0);
      const [first] = parts;
      const name = one.parts.find(({ key }) => key === first)?.name;
      return {
        ...away,
        id: `project:${project.id}`,
        group: "What each project reads",
        name: project.title,
        value:
          first !== undefined
            ? inFew(parts)
            : other
              ? `from ${other.workspace ?? other.name}: ${inFew(partsIn(other))}`
              : "nothing",
        about:
          first !== undefined
            ? `Issues of agents go to ${first}${name === undefined ? "" : `, ${name}`}.`
            : other
              ? "A project reads from one account at a time."
              : `It lists no issues from ${one.name}.`,
        dim: first === undefined,
        enter: `choose ${one.partName}s`,
        change: { kind: "open", run: () => chooseParts(app, at, one, project) },
      };
    }),
    {
      ...away,
      id: "disconnect",
      group: "",
      acts: true,
      name: `Disconnect ${one.workspace ?? one.name}`,
      value: "",
      about: "Nothing is deleted there.",
      change: { kind: "open", run: () => void disconnect() },
    },
  ];
}

function scopeOf(app: App, at: Host, one: TrackerAccount): Scope {
  const live = trackersOn(app, at.environmentId);
  const several = connectedHosts(app).length > 1;
  const now = () => live.get().accounts.find(({ id }) => id === one.id) ?? one;
  return {
    key: `${at.environmentId}:${one.id}`,
    name: several ? `${trackerName(one)}, ${at.label}` : trackerName(one),
    named: false,
    title: () => ({ text: trackerName(now()), where: hostPlace(app, at), always: true }),
    settings: () => settingsOfTracker(app, at, now()),
    counted: () => {
      const all = projectsOn(app, at);
      const reading = all.filter(({ id }) =>
        now().projects.some(({ projectId }) => projectId === id),
      ).length;
      return `${reading} of ${count(all.length, "project")}`;
    },
    problem: () => live.get().problem,
  };
}

export function openTracker(app: App, at: Host, id: string, first: string | null = null): void {
  const owner: Owner = {
    key: "tracker",
    scopes: () =>
      connectedHosts(app).flatMap((host) =>
        trackersOn(app, host.environmentId)
          .get()
          .accounts.filter(({ state }) => state !== "not connected")
          .map((one) => scopeOf(app, host, one)),
      ),
    other: "other",
    title: "Accounts of",
    placeholder: "Another tracker or account",
    gone: "This account is not connected any more.",
  };
  app.push(createSettingsPage(app, `${at.environmentId}:${id}`, first, owner));
}
