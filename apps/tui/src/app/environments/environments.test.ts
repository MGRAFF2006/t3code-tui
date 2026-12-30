import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { answerSshQuestions } from "./ssh.ts";
import { createTestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";

it("adds a machine over SSH, asks for its password without showing it, and again after a wrong one", async () => {
  const test = createTestApp();
  answerSshQuestions(test.app);
  test.client.fake.sshAsks();
  await test.play("<ctrl+k>connect a machine<enter>", "mathis@neu<enter>");
  expect(test.screen.text()).toContain("Password for mathis@neu");
  await test.play("wrong");
  expect(test.screen.text()).not.toContain("wrong");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("That was not right. Try again.");
  await test.play("geheim<enter>");
  await test.play("<ctrl+k>environments<enter>");
  expect(test.screen.text()).toMatch(/mathis@neu .*Connected/u);
});

it("puts a way first, updates T3 Code after asking", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>environments<enter><enter>", "<down><enter>1");
  expect(test.screen.text()).toMatch(/Ways to it +Tailscale/u);
  await test.play("<down><down><down><down><down><enter>");
  expect(test.screen.text()).toContain("From 0.1.17 to 0.1.18.");
  await test.play("y");
  await test.play("<ctrl+k>environments<enter>");
  expect(test.screen.text()).toMatch(/homelab-dev +\d+ threads +0\.1\.18 +Connected/u);
});

const TO_RELEASES = "<down><down><down><down><down><down><enter>";

it("moves a machine to the other releases after a look, and not back while its database forbids it", async () => {
  const test = createTestApp({ size: [100, 40] });
  await test.play("<ctrl+k>environments<enter><enter>", TO_RELEASES);
  expect(test.screen.text()).toContain("Move homelab-dev to nightly releases?");
  await test.play("y");
  expect(test.screen.text()).toContain("homelab-dev has T3 Code 0.1.19-nightly.20270102.4 now.");
  // The form is still there, with the bar on this row.
  await test.play("<enter>");
  expect(test.screen.text()).toContain("homelab-dev stays on nightly releases");
});

it("does not ask to update T3 Code in front of somebody who went on", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter><enter>", "<down><down><down><down><down>");
  test.client.fake.latency(20);
  await test.play("<enter>", "<escape><escape>");
  await soon(async () => {
    await test.pass(0);
    expect(test.screen.text()).toContain("came late.");
  });
  // Its yes would restart T3 Code there.
  expect(test.app.isFree()).toBe(true);
  await test.play("<ctrl+r>");
  expect(test.screen.text()).toContain("From 0.1.17 to 0.1.18.");
});

it("links a machine with the access that was chosen, and moves a thread to a linked one", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>environments<enter>m", "link<enter>", "homelab<enter>1");
  expect(test.screen.text()).toContain("Read only");
  await test.play("5");
  expect(test.screen.text()).toContain("may work on homelab now: Full access.");
  await test.play("<escape><ctrl+k>member<enter>", "<ctrl+k>another environment<enter>");
  expect(test.screen.text()).toMatch(/nas +No project there/u);
  await test.play("homelab<enter>y");
  await test.play("<ctrl+k>open the thread on");
  expect(test.screen.text()).toContain("Open the thread on homelab");
});

it("lets one more client in with a link, and takes it back", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>m", "who may<enter>", "let one<enter>1");
  expect(test.screen.text()).toMatch(/https?:\/\//u);
  expect(test.screen.text()).toContain("Works once, until");
  await test.play("<escape>m", "who may<enter>", "without<enter>y");
  await test.play("m", "who may<enter>");
  expect(test.screen.text()).not.toContain("without a name");
});

it("never takes away the access of this terminal", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>m", "who may<enter>");
  expect(test.screen.text()).toMatch(/this terminal/u);
});

it("opens a port of another machine here, by its number, and closes it again", async () => {
  const test = createTestApp({ size: [100, 30] });
  test.client.fake.reconnect(test.client.overview.get().hosts[1]!.environmentId);
  await test.play("<ctrl+k>environments<enter><down>m", "ports<enter>", "4321<enter>");
  await test.play("m", "ports<enter>", "4321");
  expect(test.screen.text()).toMatch(/4321 +http:\/\/localhost:4321 +open here/u);
  await test.play("<enter>x", "m", "ports<enter>", "4321");
  expect(test.screen.text()).not.toContain("open here");
});

it("reads a thread of a machine it is not connected to through the one that is linked", async () => {
  const test = createTestApp({ size: [100, 30] });
  const { hosts, threads } = test.client.overview.get();
  const near = threads.find(({ ref }) => ref.environmentId === hosts[0]!.environmentId)!;
  test.app.openThread(near.ref);
  const other = {
    environmentId: EnvironmentId.make("elsewhere"),
    threadId: ThreadId.make("far-away"),
  };
  test.app.openThread(other, { over: true });
  await test.pass(0);
  expect(test.app.page().key).toBe("linked:elsewhere:far-away");
  expect(test.screen.text()).toContain("Rotate the backups");
  expect(test.screen.text()).toContain(`Read through ${hosts[0]!.label}`);
  // Letters write nothing, and one step back leads to the thread it came from.
  await test.play("jkgGnp<escape>");
  expect(test.app.page().key).toMatch(/^thread:/u);
});

it("shares the pull requests of a machine, and takes that back", async () => {
  const test = createTestApp({ size: [100, 40] });
  await test.play("<ctrl+k>environments<enter><enter>");
  const marked = () => test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  for (let at = 0; at < 30 && !marked().includes("Pull requests"); at += 1)
    await test.play("<down>");
  await test.play("<enter>3");
  expect(marked()).toMatch(/Pull requests +read and act/u);
  await test.play("<escape><ctrl+z>");
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/Pull requests +not shared/u);
});

it("keeps the old address of a machine when nothing answers at the new one, until Enter comes twice", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play(
    "<ctrl+k>environments<enter><enter>",
    "<enter>e<ctrl+u>http://off.invalid:1<enter>",
  );
  expect(test.screen.text()).toContain("Nothing answers at http://off.invalid:1.");
  // What was typed is still there, and the machine keeps its way.
  expect(test.screen.text()).toContain("❯ http://off.invalid:1");
  await test.play("2<enter>");
  expect(test.screen.text()).toContain("Nothing answers at http://off.invalid:12.");
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/Ways to it .*http:\/\/off\.invalid:12/u);
});

it("keeps what is typed for a machine that is away while Ctrl+R tries it again", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter><enter>", "<end><home><down><down><down><enter>");
  expect(test.screen.text()).toContain("Name of the machine");
  const { environmentId } = test.client.overview.get().hosts[0]!;
  test.client.fake.disconnect(environmentId);
  await test.play("two<enter>");
  expect(test.screen.text()).toContain("Ctrl+R tries it now");
  await test.play("<ctrl+r>");
  expect(test.screen.text()).toContain("homelab-devtwo");
});

it("tries the machine first when something is tried again that failed because it was away", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>golden<enter><escape>");
  const { environmentId } = test.app.target()!.ref;
  test.client.fake.disconnect(environmentId);
  const done = test.app.act(
    async () => {
      const host = test.client.overview
        .get()
        .hosts.find((one) => one.environmentId === environmentId)!;
      return host.phase === "connected"
        ? { ok: true }
        : { ok: false, message: `${host.label} is not connected. Wait for it.` };
    },
    { say: "It went through." },
  );
  expect(await done).toBe(false);
  await test.play("<ctrl+r>");
  test.client.fake.reconnect(environmentId);
  await test.pass(100);
  expect(test.screen.text()).toContain("It went through.");
});

it("says that the machine is away where only it could list something", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>m", "who may<enter>");
  const { environmentId } = test.client.overview.get().hosts[0]!;
  test.client.fake.disconnect(environmentId);
  await test.play("nobody");
  expect(test.screen.text()).toContain("homelab-dev is away. Ctrl+R tries it now.");
});
