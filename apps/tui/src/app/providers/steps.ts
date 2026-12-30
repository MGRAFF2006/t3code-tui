/** What can be done with an agent of a machine, and what is due first. */
import type { ProviderInfo } from "../../client/areas/providers/types.ts";
import type { Host } from "../../client/types.ts";
import type { App } from "../types.ts";
import { providersOf } from "./known.ts";
import { createSignInPage } from "./sign-in-page.ts";

export interface Agent {
  readonly host: Host;
  readonly info: ProviderInfo;
}

export type Step = "on" | "install" | "sign in" | "update";

export function nextStep({
  enabled,
  state,
  canInstall,
  account,
  update,
  updating,
}: ProviderInfo): Step | null {
  if (!enabled) return "on";
  if (canInstall) return "install";
  // Some work without an account.
  if (state !== "ready" && !account.signedIn && account.canSignIn) return "sign in";
  return update?.action && updating === null ? "update" : null;
}
export const STEP_WORDS: Readonly<Record<Step, string>> = {
  on: "turn on",
  install: "install",
  "sign in": "sign in",
  update: "update",
};

export function setEnabled(app: App, { host, info }: Agent, enabled: boolean): void {
  void app.act(() => providersOf(app, host.environmentId).setEnabled(info.id, enabled), {
    say: `${info.name} is ${enabled ? "on" : "off"}.`,
  });
}

export function update(app: App, { host, info }: Agent): void {
  const run = () =>
    void app.act(() => providersOf(app, host.environmentId).update(info.id), {
      say: `${info.name} is up to date.`,
      busy: `Updating ${info.name}`,
    });
  const { title, detail, command } = info.update ?? {};
  app.open({
    kind: "choose",
    title: `Update ${info.name} on ${host.label}?`,
    text: [
      [title, detail].filter(Boolean).join(", "),
      command ? `This runs there: ${command}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    answers: [
      { key: "y", label: "Update it", run },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}

export const signIn = (app: App, agent: Agent, left?: string) =>
  app.push(createSignInPage(app, agent, "sign in", undefined, left));
export const install = (app: App, agent: Agent) =>
  app.push(createSignInPage(app, agent, "install"));

export function signOut(app: App, { host, info }: Agent): void {
  const run = () => {
    const account = app.client.signInAgent(host.environmentId, info.id);
    void app
      .act(() => account.signOut(), {
        say: `Signed out of ${info.name}.`,
        busy: `Signing out of ${info.name}`,
      })
      .finally(() => account.close());
  };
  app.open({
    kind: "choose",
    title: `Sign out of ${info.name} on ${host.label}?`,
    text: info.account.signOutQuestion,
    answers: [
      { key: "y", label: "Sign out", run },
      { key: "n", label: "Stay signed in", run: () => {} },
    ],
  });
}

export function take(app: App, agent: Agent): boolean {
  const step = nextStep(agent.info);
  if (step === "on") setEnabled(app, agent, true);
  else if (step === "install") install(app, agent);
  else if (step === "sign in") signIn(app, agent);
  else if (step === "update") update(app, agent);
  return step !== null;
}
