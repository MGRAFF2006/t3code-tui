/** A person and a shell, on the made-up data. The screens are those of the design at every size. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { key, mouse } from "../../ui/testing.ts";
import { serveEmulator } from "../../ui/emulator/testing.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { findRows } from "./reading.ts";
import { soon } from "../testing-soon.ts";

let stopServing = () => {};
beforeAll(() => {
  stopServing = serveEmulator();
});
afterAll(() => stopServing());

const keyOf = (name: string) => key(name.replace(/^<|>$/gu, ""));
const hints = (test: TestApp) => test.screen.row(test.screen.terminal.rows - 1);
/** The emulator loads outside of the clock of the test. */
const shows = (test: TestApp, text: string) =>
  soon(async () => {
    await test.pass(0);
    expect(test.screen.text()).toContain(text);
  });

const open = async (size: readonly [number, number] = [80, 24]) => {
  const test = createTestApp({ size });
  await test.play("<ctrl+k>golden<enter>", "<ctrl+t>");
  await shows(test, "localhost:5173");
  return test;
};

describe("terminal", () => {
  it.each([
    [60, 15],
    [80, 24],
    [120, 40],
    [200, 50],
  ] as const)("looks like the design at %ix%i", async (columns, rows) => {
    const test = await open([columns, rows]);
    const stored = (name: string) =>
      expect(test.screen.snapshot()).toMatchFileSnapshot(
        `./screens/${name}-${columns}x${rows}.txt`,
      );
    await stored("typing");
    await test.play("<ctrl+t><up>");
    await stored("reading");
  });

  it("gives the shell every key but one", async () => {
    const test = await open();
    await test.play("ls -?<backspace><backspace><backspace><enter>");
    await shows(test, "README.md  docs");
    // Letters, Ctrl+K and Escape are the shell's too.
    await test.play("<ctrl+k>");
    expect(test.screen.text()).not.toContain("Threads and commands");
    expect(hints(test)).toContain("^T leave the shell");
    expect(test.screen.cursor).not.toBeNull();
    await test.play("<ctrl+t>");
    expect(test.screen.cursor).toBeNull();
    expect(hints(test)).toContain("Enter type   ^T back");
    await test.play("<enter>");
    expect(test.screen.cursor).not.toBeNull();
  });

  it("goes back to where it was opened, and finds the same shell again", async () => {
    const test = await open();
    await test.play("echo kept<ctrl+t><escape>");
    expect(test.screen.row(0)).toContain("Golden score");
    await test.play("<ctrl+t>");
    await shows(test, "echo kept");
  });

  it("a second ^T leaves it", async () => {
    const test = await open();
    await test.play("<ctrl+t><ctrl+t>");
    expect(test.screen.row(0)).toContain("Golden score");
    expect(test.app.page().shell).toBeUndefined();
  });

  it("keeps what is typed before the screen of the shell is there", async () => {
    const test = await open();
    await test.play("<ctrl+t><escape>");
    for (const key of ["<ctrl+t>", ..."echo early"]) test.screen.send(keyOf(key));
    await shows(test, "echo early");
  });

  it("puts marked rows into the message, behind what is written there", async () => {
    const test = await open();
    await test.play("<ctrl+t><escape>why");
    await test.play("<ctrl+t>");
    await shows(test, "localhost:5173");
    await test.play("<ctrl+t><up><shift+up>i");
    expect(hints(test)).toContain("2 rows in your next message.");
    expect(test.screen.text()).toMatch(/❯ why \[.+, lines \d-\d\]/u);
    // What is typed next is for the agent and never for the shell.
    await test.play("is that");
    expect(test.screen.text()).toMatch(/lines \d-\d\] is that/u);
    expect(test.app.page().shell).toBeUndefined();
  });

  it("takes the last command with its output when no row was chosen", async () => {
    const test = await open();
    await shows(test, "localhost:5173");
    await test.play("<ctrl+t><ctrl+k>new terminal<enter>");
    await shows(test, "$");
    await test.play("i");
    await test.play("<ctrl+c>");
    await test.play("ls<enter>");
    await shows(test, "README.md  docs");
    await test.play("<ctrl+t>i");
    expect(hints(test)).toContain("The last command, 2 rows, in your next message.");
    const { draft } = test.client.open(test.app.page().thread!()!);
    expect(draft.get()).toMatch(/\| .*\$ ls\n.*\| README\.md {2}docs/u);
  });

  it("starts a second one, switches between them and closes it", async () => {
    const test = await open();
    await test.play("<ctrl+t><ctrl+k>new terminal<enter>");
    await shows(test, "$");
    expect(test.screen.row(0)).toContain("Terminal 2 of 2");
    await test.play("<ctrl+t>p");
    await shows(test, "localhost:5173");
    await test.play("x");
    expect(test.screen.text()).toContain("What runs in it is ended");
    await test.play("n<enter><ctrl+t>n");
    await shows(test, "Terminal 2 of 2");
    // T3 can be late to know of a command, so it asks here too.
    await test.play("x");
    expect(test.screen.text()).toContain("it can be a minute late");
    await test.play("y");
    await shows(test, "localhost:5173");
    expect(test.app.client.terminals.get().terminals).toHaveLength(1);
  });

  it("closes when the shell ends", async () => {
    const test = await open();
    await test.play("<ctrl+t><ctrl+k>new terminal<enter>");
    await shows(test, "Terminal 2 of 2");
    await shows(test, "$");
    await test.play("exit<enter>");
    await shows(test, "localhost:5173");
    expect(hints(test)).toContain("Terminal 2 ended.");
  });

  it("keeps what is typed from the page behind when the shell ends by itself", async () => {
    const test = await open();
    const ref = test.app.page().thread!()!;
    const golden = () => test.app.rowOf(ref);
    await test.play("git sta");
    const [shell] = test.client.terminals.get().terminals;
    await test.client.terminal(ref, shell!.id, { columns: 80, rows: 20 }).end();
    await test.pass(100);
    // Somebody types on without looking. Behind this page these would be commands, or a message.
    await test.play("tus<enter>");
    await test.pass(500);
    await test.play("sss<enter>");
    expect(test.screen.text()).toContain("Keys go nowhere now");
    await test.pass(1_000);
    expect(test.app.page().key).toMatch(/^thread:/u);
    expect(golden()?.shelf).toBe("active");
    expect(test.client.open(ref).draft.get()).toBe("");
    expect(
      test.client
        .open(ref)
        .get()
        .entries.some((e) => "text" in e && e.text === "sss"),
    ).toBe(false);
  });

  it("runs the commands of the project in a shell of their own", async () => {
    const test = await open();
    await test.play("<ctrl+t><ctrl+k>run test<enter>");
    await shows(test, "48 passed");
    expect(test.app.client.terminals.get().terminals).toHaveLength(2);
  });

  it("copies marked rows and finds text", async () => {
    const test = await open();
    await test.play("ls<enter>");
    await shows(test, "README.md");
    await test.play("<ctrl+t><up>c");
    expect(test.screen.copied.at(-1)).toBe("README.md  docs  public  src");
    await test.play("<shift+up>c");
    expect(test.screen.copied.at(-1)).toContain("ls\nREADME.md");
    await test.play("<ctrl+f>localhost");
    expect(test.screen.text()).toContain("Find  1 of 1");
    await test.play("<tab>c");
    expect(test.screen.copied.at(-1)).toBe("Local: http://localhost:5173/");
    await test.pass(4_000);
    expect(hints(test)).toContain("b open link");
  });

  it("copies text marked with the mouse, and then Ctrl+C is the shell's again", async () => {
    const test = await open();
    await test.send(mouse("press", 0, 3));
    await test.send(mouse("drag", 5, 3));
    await test.send(mouse("release", 5, 3));
    await test.play("<ctrl+c>");
    expect(test.screen.copied.at(-1)).toBe("Local:");
    await test.play("<ctrl+c>");
    await shows(test, "^C");
    expect(test.screen.copied).toHaveLength(1);
  });

  it("says that nothing reaches the shell while the machine is away", async () => {
    const test = await open();
    const { ref } = test.app.overview().threads.find((row) => row.title.startsWith("Golden"))!;
    test.client.fake.disconnect(ref.environmentId);
    await test.pass(0);
    expect(test.screen.row(0)).toMatch(/connecting|not connected/u);
    await test.play("x");
    expect(test.screen.text()).toContain("nothing reaches the shell");
    test.client.fake.reconnect(ref.environmentId);
    await test.play("back");
    await shows(test, "back");
  });

  it("scrolls back with the wheel and comes back when somebody types", async () => {
    const test = await open();
    for (let i = 0; i < 20; i++) await test.play("ls<enter>");
    await shows(test, "README.md");
    await test.send(mouse("wheel-up", 10, 10));
    await test.play("<ctrl+t>");
    expect(test.screen.row(1)).toMatch(/↑ \d+ lines {2}↓ 3 more/u);
    await test.play("<enter>x");
    await test.play("<ctrl+t>");
    expect(test.screen.row(1)).not.toContain("more");
  });

  it("lists every terminal with what runs in it", async () => {
    const test = await open();
    await test.play("<ctrl+t><ctrl+k>terminals<enter>");
    expect(test.screen.text()).toContain("$ pnpm dev");
    await expect(test.screen.snapshot()).toMatchFileSnapshot("./screens/list-80x24.txt");
    await test.play("<enter>");
    await shows(test, "localhost:5173");
  });

  it("closes a terminal from the list, after a question while something runs", async () => {
    const test = await open();
    const left = () => test.client.terminals.get().terminals.filter((row) => !row.ended).length;
    const before = left();
    await test.play("<ctrl+t><ctrl+k>terminals<enter>");
    await test.pass(500);
    await test.play("m");
    expect(test.screen.text()).toContain("Close terminal");
    await test.play("<escape>", "x", "n");
    expect(left()).toBe(before);
    await test.play("x", "y");
    expect(left()).toBe(before - 1);
  });

  it("begins a new shell as the settings of this client say", async () => {
    const client = createFakeClient();
    const started = vi.spyOn(client, "terminal");
    const test = createTestApp({ client });
    await test.play("<ctrl+k>shell: that of<enter>", "<enter>", "fish -l<enter>");
    expect(test.screen.text()).toContain("Only the program, without arguments.");
    await test.play("<ctrl+u>fish<enter>", "<escape>");
    await test.play("<ctrl+k>golden<enter>", "<ctrl+t>");
    await shows(test, "localhost:5173");
    expect(started.mock.lastCall?.[4]).toEqual({ shell: "fish", folder: "thread" });
  });

  it("asks soon again for the commands of a project whose machine was still loading", async () => {
    const test = createTestApp({ size: [80, 24] });
    test.client.fake.failNext("terminals.actions", "devbox is still loading.");
    await test.play("<ctrl+k>golden<enter>", "<ctrl+k>run test");
    expect(test.screen.text()).not.toContain("Run Test");
    await test.play("<esc>");
    await test.pass(2_100);
    await test.play("<ctrl+k>run test");
    expect(test.screen.text()).toContain("Run Test");
  });
});

it("finds text with and without capitals", () => {
  const rows = ["Error: no file", "error, error"];
  expect(findRows(rows, "error")).toHaveLength(3);
  expect(findRows(rows, "Error")).toEqual([{ row: 0, at: 0 }]);
  expect(findRows(rows, " ")).toEqual([]);
});
