import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { TrackerAccount, TrackerArea, TrackersState } from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This account is not there any more.";
const LINEAR = {
  name: "Linear",
  keyName: "Personal API key",
  keyPage: "https://linear.app/settings/account/security",
  fields: [],
  partName: "team",
};
const JIRA = {
  name: "Jira",
  keyName: "API token",
  keyPage: "https://id.atlassian.com/manage-profile/security/api-tokens",
  fields: [
    { key: "site", label: "Site", example: "your-team.atlassian.net", value: "" },
    { key: "email", label: "Email", example: "you@example.com", value: "" },
  ],
  partName: "project",
};
const PARTS = {
  Linear: [
    { key: "SCO", name: "Scoreboard" },
    { key: "WEB", name: "Website" },
  ],
  Jira: [{ key: "CLUB", name: "Club" }],
};
const lineOf = ({ state, account, keyName, name, partName, projects }: TrackerAccount) => {
  if (state === "not connected")
    return `Not connected. Add your ${keyName.replace("Personal", "personal").replace("Token", "token")} to list its issues.`;
  if (state === "rejected") return "The saved credential was rejected.";
  return projects.length === 0
    ? `Connected as ${account} · no projects linked yet. Link one to a ${name} ${partName} to list its issues.`
    : `Connected as ${account} · ${projects.length} ${projects.length === 1 ? "project" : "projects"} linked`;
};
const withLine = (one: TrackerAccount): TrackerAccount => ({ ...one, line: lineOf(one) });

/** Linear is connected and one project reads a team of it. Jira is not. A key with "wrong" in it is refused. */
export function fakeTrackers(simulation: Simulation, projectId: ProjectId): TrackerArea {
  const machines = new Map<string, Source<TrackersState>>();
  const start: ReadonlyArray<TrackerAccount> = [
    {
      ...LINEAR,
      id: "linear:",
      workspace: "judo-club",
      state: "connected" as const,
      account: "Someone",
      line: "",
      parts: PARTS.Linear,
      projects: [{ projectId, parts: ["SCO"] }],
      takesAnother: true,
    },
    {
      ...JIRA,
      id: "jira:",
      workspace: null,
      state: "not connected" as const,
      account: null,
      line: "",
      parts: [],
      projects: [],
      takesAnother: false,
    },
  ].map(withLine);
  let added = 0;
  return {
    trackers: (environmentId) => {
      const state =
        machines.get(environmentId) ??
        createSignal<TrackersState>({
          loading: false,
          problem: null,
          locked: null,
          accounts: start,
        });
      machines.set(environmentId, state);
      const find = (id: string) => state.get().accounts.find((one) => one.id === id);
      const put = (accounts: ReadonlyArray<TrackerAccount>) => {
        state.set({ ...state.get(), accounts: accounts.map(withLine) });
        return ok;
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        connect: (id, { key, fields, another = false }) =>
          simulation.act("trackers.connect", environmentId, () => {
            const one = find(id);
            if (!one) return fail(GONE);
            if (key.trim() === "") return fail(`Enter the ${one.keyName}.`);
            const missing = one.fields.find((field) => !fields[field.key]?.trim());
            if (missing) return fail(`Enter the ${missing.label.toLowerCase()} first.`);
            if (key.includes("wrong")) return fail(`${one.name} rejected the ${one.keyName}.`);
            const next: TrackerAccount = {
              ...one,
              state: "connected",
              account: another ? "Someone else" : "Someone",
              workspace: another ? "second-club" : (one.workspace ?? "judo-club"),
              fields: one.fields.map((field) => ({ ...field, value: fields[field.key]!.trim() })),
              parts: PARTS[one.name as keyof typeof PARTS],
              takesAnother: !another && one.id.endsWith(":"),
            };
            const { accounts } = state.get();
            if (!another) return put(accounts.map((other) => (other === one ? next : other)));
            added += 1;
            const extra = { ...next, id: `${one.id}${added}`, projects: [] };
            return put(accounts.flatMap((other) => (other === one ? [other, extra] : [other])));
          }),
        disconnect: (id) =>
          simulation.act("trackers.disconnect", environmentId, () => {
            const one = find(id);
            if (!one) return fail(GONE);
            const { accounts } = state.get();
            if (!id.endsWith(":")) return put(accounts.filter((other) => other !== one));
            const next = {
              ...one,
              state: "not connected" as const,
              account: null,
              workspace: null,
              parts: [],
              projects: [],
              takesAnother: false,
            };
            return put(accounts.map((other) => (other === one ? next : other)));
          }),
        bind: (id, project, parts) =>
          simulation.act("trackers.bind", environmentId, () =>
            find(id)
              ? put(
                  state.get().accounts.map((one) => ({
                    ...one,
                    projects: [
                      ...one.projects.filter((each) => each.projectId !== project),
                      ...(one.id === id && parts.length > 0 ? [{ projectId: project, parts }] : []),
                    ],
                  })),
                )
              : fail(GONE),
          ),
        refresh: () => {},
        close: () => {},
      };
    },
  };
}
