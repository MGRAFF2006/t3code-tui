import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { readArguments } from "../arguments.ts";
import { entryText } from "../desktop/entry.ts";
import { pairingAddress } from "../open-thread.ts";
import { createTestApp } from "../testing.ts";
import { runCommand } from "./run.ts";

async function called(words: ReadonlyArray<string>, folder = "/", input = "") {
  const command = readArguments(words);
  if (command.kind !== "command") throw new Error(`This is ${command.kind}.`);
  const client = createFakeClient();
  const before = new Set(client.overview.get().threads.map(({ key }) => key));
  const printed: Array<string> = [];
  const told: Array<string> = [];
  const code = await runCommand(command, {
    client,
    folder,
    print: (line) => printed.push(line),
    tell: (line) => told.push(line),
    input: async () => input,
    later: () => () => {},
  });
  const fresh = client.overview.get().threads.filter(({ key }) => !before.has(key));
  return { code, printed, told: told.join("\n"), fresh, client };
}

it("lists threads for a program, with what needs the person", async () => {
  const { code, printed } = await called(["list", "--json"]);
  const rows = JSON.parse(printed.join("\n")) as ReadonlyArray<Record<string, unknown>>;
  expect(code).toBe(0);
  expect(rows.filter(({ needsYou }) => needsYou === true).length).toBeGreaterThan(0);
  expect(rows[0]).toMatchObject({ id: expect.any(String), state: expect.any(String) });
});

it("starts a thread in the project of the folder, and nowhere when there is none", async () => {
  const client = createFakeClient();
  const own = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const started = await called(["new", "Fix", "the timer"], `${own.path}/src`);
  expect(started.fresh.map(({ projectId }) => projectId)).toEqual([own.id]);
  expect(started.printed).toEqual([started.fresh[0]!.ref.threadId]);
  const nowhere = await called(["new", "Fix it"], "/tmp");
  expect([nowhere.code, nowhere.fresh.length]).toEqual([1, 0]);
  expect(nowhere.told).toContain("/tmp belongs to no project.");
});

it("takes what stands after -- as it is", () => {
  expect(readArguments(["send", "id", "--", "-dash"])).toMatchObject({ text: "-dash" });
  expect(readArguments(["new", "--in", "a", "--", "--in"])).toMatchObject({
    project: "a",
    text: "--in",
  });
  expect(readArguments(["new", "a", "--", "b"])).toMatchObject({ text: "a -- b" });
});

it("never guesses which thread or task is meant", async () => {
  expect((await called(["send", "nothing like this", "Hello"])).told).toContain(
    "No connected machine has a thread called nothing like this.",
  );
  expect(await called(["run", "look at the BACKUPS"])).toMatchObject({ code: 0 });
  expect((await called(["send", "x", "-"], "/", " \n")).told).toBe("There is no text.");
});

it("asks before a link adds a machine, which any page can hold", async () => {
  const address = "http://192.168.178.31:3773/pair#token=ABC";
  const link = `t3code://pair?pairingUrl=${encodeURIComponent(address)}`;
  expect(pairingAddress(link)).toBe(address);
  expect(pairingAddress("t3code://new?prompt=hi")).toBe(null);
  const { openWhenKnown } = await import("../open-thread.ts");
  const test = createTestApp();
  openWhenKnown(test.app, link);
  await test.play("");
  expect(test.screen.text()).toContain("Connect to 192.168.178.31:3773?");
  expect(test.screen.text()).not.toContain("ABC");
});

it("writes a menu entry that starts a program whose folder has odd characters", () => {
  expect(entryText("/home/a/.local/bin/t3-tui", null)).toContain(
    "\nExec=/home/a/.local/bin/t3-tui --window %u\n",
  );
  expect(entryText("/home/a b/50%/$x/t3-tui", null)).toContain(
    '\nExec="/home/a b/50%%/\\\\$x/t3-tui" --window %u\n',
  );
});
