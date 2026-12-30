import { afterAll, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { serveEmulator } from "../../ui/emulator/testing.ts";
import { createTestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";

afterAll(serveEmulator());

const OPEN = "<ctrl+k>providers<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN, "j");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/providers-${columns}x${rows}.txt`,
  );
  await test.play("j", "<enter>");
  await test.pass(10);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/sign-in-${columns}x${rows}.txt`,
  );
});

it("Enter does what is due: updates, installs and turns on", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play(OPEN, "j", "<enter>");
  expect(test.screen.text()).toContain("Update Claude on homelab-dev?");
  await test.play("n");
  expect(test.screen.text()).not.toContain("up to date.");
  await test.play("<enter>", "y");
  expect(test.screen.text()).toContain("Claude is up to date.");
  await test.play("jj", "<enter>");
  await test.pass(10);
  // Without a yes there is nothing on its page, so it is gone again.
  for (const no of ["n", "<escape>"]) {
    await test.play(no);
    await test.pass(10);
    expect(test.screen.text()).toMatch(/Another agent or account/u);
    await test.play("<enter>");
    await test.pass(10);
  }
  await test.play("y");
  expect(test.screen.text()).toContain("Pi is installed on homelab-dev.");
  await test.play("j", "<enter>");
  expect(test.screen.text()).toContain("OpenCode is on.");
});

it("goes on after the choice of a way was left", async () => {
  const fake = createFakeClient();
  const way = (id: string) => ({ id, name: id, explanation: null, email: null });
  const client: typeof fake = {
    ...fake,
    signInAgent: (environmentId, id) => {
      const all = fake.signInAgent(environmentId, id);
      return { ...all, get: () => ({ ...all.get(), methods: [way("Account"), way("Key")] }) };
    },
  };
  const test = createTestApp({ client });
  await test.play(OPEN, "jj", "<enter>");
  await test.pass(10);
  await test.play("<escape>");
  expect(test.screen.text()).toContain("Enter chooses how to sign in.");
  await test.play("<enter>", "1");
  expect(test.screen.text()).toContain("WDJB-MJHT");
});

it("never shows what is typed for a sign-in, and ends on the list", async () => {
  const client = createFakeClient();
  client.fake.signInAsks({
    kind: "form",
    fields: [{ name: "key", label: "API key", secret: true }],
  });
  const test = createTestApp({ client });
  await test.play(OPEN, "jj", "<enter>");
  await test.pass(10);
  await test.play("<enter>", "sk-made-up");
  expect(test.screen.text()).toContain("**********");
  expect(test.screen.text()).not.toContain("made-up");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("Signed in to Cursor on homelab-dev.");
  await test.play("m", "sign out<enter>");
  expect(test.screen.text()).toContain("stops running threads");
  await test.play("y");
  expect(test.screen.text()).toContain("Signed out of Cursor.");
});

it("gives the keys to a sign-in program until Ctrl+T, and stops it with Esc", async () => {
  const client = createFakeClient();
  client.fake.signInAsks({ kind: "terminal", output: "Which account?\r\n> " });
  const test = createTestApp({ client });
  await test.play(OPEN, "jj", "<enter>");
  await soon(async () => {
    await test.pass(10);
    expect(test.screen.text()).toContain("Which account?");
  });
  await test.play("<escape>");
  expect(test.screen.text()).toContain("Sign in to Cursor");
  await test.play("<ctrl+t>", "<escape>");
  expect(test.screen.text()).toContain("Not signed in");
});
