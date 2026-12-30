/** Settings, providers and usage of a machine. */
import { report, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

async function settings(client: T3Client) {
  const { environmentId, id } = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const all = client.settings(environmentId);
  report(
    "the settings of a machine",
    await until(all, ({ loading }) => !loading),
    all.get().settings.length,
  );
  const one = (name: string, of = all) => of.get().settings.find((setting) => setting.id === name)!;
  report(
    "each has a name, a group and a value in words",
    all
      .get()
      .settings.every(
        ({ label, group, shown, kind }) =>
          label !== "" && group !== "" && (shown !== "" || kind.type === "text"),
      ),
    all.get().settings.map(({ label, shown }) => `${label}: ${shown}`),
  );
  report(
    "none is locked for this client",
    all.get().settings.every(({ locked }) => locked === null),
  );

  const days = await all.set("sidebarAutoSettleAfterDays", 12);
  report(
    "a number",
    days.ok && (await until(all, () => one("sidebarAutoSettleAfterDays").shown === "12 days")),
    one("sidebarAutoSettleAfterDays"),
  );
  const never = await all.set("sidebarAutoSettleAfterDays", null);
  report(
    "or never",
    never.ok && (await until(all, () => one("sidebarAutoSettleAfterDays").shown === "Never")),
  );
  const wrong = await all.set("sidebarAutoSettleAfterDays", 4000);
  report("nothing out of its range", !wrong.ok, said(wrong));
  await all.reset("sidebarAutoSettleAfterDays");
  report(
    "back to the default",
    await until(all, () => one("sidebarAutoSettleAfterDays").from === "default"),
    one("sidebarAutoSettleAfterDays").shown,
  );
  const part = await all.set("sourceControlWritingStyle.customInstructions", "Kurze Sätze.");
  report(
    "a part of a setting",
    part.ok &&
      (await until(
        all,
        () => one("sourceControlWritingStyle.customInstructions").value === "Kurze Sätze.",
      )) &&
      one("sourceControlWritingStyle.mode").from === "default",
  );
  await all.reset("sourceControlWritingStyle.customInstructions");
  const idle = await all.set("idleCompaction", "off");
  report(
    "one with an old and a new name",
    idle.ok && (await until(all, () => one("idleCompaction").shown === "Never")),
    said(idle),
  );
  await all.reset("idleCompaction");

  const own = client.settings(environmentId, id);
  await until(own, ({ loading }) => !loading);
  const before = one("defaultRuntimeMode").value;
  const other = before === "approval-required" ? "full-access" : "approval-required";
  const set = await own.set("defaultRuntimeMode", other);
  report(
    "one project differs",
    set.ok &&
      (await until(own, () => one("defaultRuntimeMode", own).from === "project")) &&
      one("defaultRuntimeMode").value === before,
    one("defaultRuntimeMode", own),
  );
  const fresh = client.newThreadDefaults(environmentId, id);
  report(
    "and its new threads know",
    await until(
      fresh,
      (value) => value?.runtimeMode === other && value.runtimeModeFrom === "project",
    ),
    fresh.get(),
  );
  const machine = await own.set("keepAwakeWhileAgentsWork", false);
  report("not what is the machine's", !machine.ok, said(machine));
  const back = await own.reset("defaultRuntimeMode");
  report(
    "back to the machine's",
    back.ok && (await until(own, () => one("defaultRuntimeMode", own).from !== "project")),
    one("defaultRuntimeMode", own).from,
  );
  own.close();
  all.close();
}

async function providers(client: T3Client) {
  const { environmentId } = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const all = client.providers(environmentId);
  report(
    "the agents of a machine",
    await until(all, ({ loading }) => !loading),
    all.get().providers.map(({ name, state, headline, version, enabled, update, account }) => ({
      name,
      enabled,
      state,
      headline,
      version,
      update: update?.title,
      line: account.line,
    })),
  );
  report("this client may change them", all.get().locked === null, all.get().locked);
  const fresh = all.get().providers[0]!.checkedAt;
  const refreshed = await all.refresh();
  report(
    "looks again",
    refreshed.ok &&
      (await until(all, (state) => state.providers.some(({ checkedAt }) => checkedAt > fresh))),
    said(refreshed),
  );

  const one = (id: string) => all.get().providers.find((agent) => agent.id === id);
  const target =
    all.get().providers.find(({ driver, enabled }) => enabled && driver.startsWith("devReplay")) ??
    all.get().providers.find(({ enabled }) => enabled)!;
  const off = await all.setEnabled(target.id, false);
  report(
    "one is switched off",
    off.ok && (await until(all, () => one(target.id)?.enabled === false)),
    { ...one(target.id), models: one(target.id)?.models.length, said: said(off) },
  );
  const on = await all.setEnabled(target.id, true);
  report(
    "and on again",
    on.ok &&
      (await until(
        all,
        () => one(target.id)?.enabled === true && one(target.id)?.state === target.state,
        30_000,
      )),
    one(target.id)?.headline,
  );
  const none = await all.update(target.id);
  report("no update where there is none", !none.ok, said(none));

  for (const agent of all.get().providers.filter(({ account }) => account.canSignIn)) {
    const signIn = client.signInAgent(environmentId, agent.id);
    const known = await until(signIn, ({ loading }) => !loading);
    report(`the sign-in of ${agent.name}`, known, signIn.get());
    const early = await signIn.enter({ key: "x" });
    report("nothing to fill in before it runs", !early.ok, said(early));
    const stop = await signIn.cancel();
    report("nothing to stop", !stop.ok, said(stop));
    if (signIn.get().methods.some(({ id }) => id === "apiKey")) {
      const start = await signIn.start("apiKey");
      report(
        "it asks for a key",
        start.ok && (await until(signIn, ({ step }) => step?.kind === "form")),
        signIn.get().step,
      );
      const end = await signIn.cancel();
      report(
        "and is stopped",
        end.ok &&
          (await until(signIn, ({ step, phase }) => step === null && phase === "cancelled")),
        signIn.get().phase,
      );
    }
    signIn.close();
  }
  all.close();
}

async function usage(client: T3Client) {
  const view = client.usage(7);
  report(
    "usage is counted",
    await until(view, ({ loading, refreshing }) => !loading && !refreshing, 90_000),
    view.get(),
  );
  report("a week has seven days", view.get().timeline.length === 7);
  report(
    "the agents add up",
    view.get().agents.reduce((sum, { tokens }) => sum + tokens, 0) === view.get().total.tokens,
  );
  view.period(1);
  report(
    "another period",
    (await until(
      view,
      ({ days, loading, refreshing }) => days === 1 && !loading && !refreshing,
      60_000,
    )) && view.get().timeline.length >= 24,
    view.get().timeline.length,
  );
  const again = await view.refresh();
  report("counts again", again.ok, said(again));
  const question = view.get().questions[0];
  if (question) {
    const answer = await view.answer(question.id, true);
    report(
      "a question is answered",
      answer.ok &&
        (await until(view, ({ questions }) => questions.every(({ id }) => id !== question.id))),
      said(answer),
    );
  } else report("no question is open", true);
  const reset = await view.useReset("nobody", "next");
  report("no reset for nobody", !reset.ok, said(reset));
  view.close();
}

export const machine = { settings, providers, usage };
