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

export const machine = { settings };
