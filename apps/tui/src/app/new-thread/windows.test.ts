/** Two windows on the page for a new thread of one project, with the drafts of the real client on the disk. */
// oxlint-disable effecttsgo/node-builtin-import -- the store under test is a folder, and a window is a program
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { createAttachmentFiles } from "../../client/attachments.ts";
import { createLines } from "../../client/areas/lines/live.ts";
import { createDrafts, newThreadDraft, storedDrafts } from "../../client/drafts.ts";
import { createFakeClient } from "../../client/fake.ts";
import { programNamed } from "../../client/files.ts";
import { createSignal } from "../../client/signal.ts";
import type { Draft } from "../../client/types.ts";
import { openStore } from "../../client/store.ts";
import { settingsInMemory } from "../settings.ts";
import { createTestApp } from "../testing.ts";

const ends: Array<() => void> = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
});

/** Programs of one person on one computer. */
function computer() {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-windows-"));
  ends.push(() => NodeFS.rmSync(folder, { recursive: true, force: true }));
  const fake = createFakeClient();
  const file = settingsInMemory();
  const open = async () => {
    const program = NodeChildProcess.spawn("sleep", ["600"]);
    ends.push(() => program.kill("SIGKILL"));
    const store = openStore(folder, programNamed(program.pid!));
    const drafts = createDrafts(store, {
      ...createAttachmentFiles(folder),
      uploads: createSignal({}),
      want: () => {},
      retry: () => {},
    });
    const boxes = new Set<Draft>();
    const newDraft = (environmentId: EnvironmentId, projectId: ProjectId) => {
      const draft = drafts.open(newThreadDraft(environmentId, projectId));
      if (!projectId.endsWith(":aside")) boxes.add(draft);
      return draft;
    };
    const test = createTestApp({
      file,
      size: [110, 34],
      client: {
        ...fake,
        ...createLines(drafts),
        stash: drafts.stash,
        stashDraft: drafts.stashDraft,
        stashOthers: drafts.stashOthers,
        unstash: drafts.unstash,
        newDraft,
        newDrafts: () =>
          drafts.ofNewThreads().map(({ key, ...draft }) => {
            const [, environmentId, projectId] = key.split(":");
            return {
              ...draft,
              environmentId: environmentId as EnvironmentId,
              projectId: projectId as ProjectId,
            };
          }),
        startThread: async (input) => {
          drafts.flush();
          const key = newThreadDraft(input.environmentId, input.projectId);
          storedDrafts(store).consume(key, input.text);
          drafts.sent(key, input.text);
          return fake.startThread({ ...input, attachments: [] });
        },
      },
    });
    const end = async (how: "quit" | "killed") => {
      if (how === "quit") {
        test.app.stop();
        drafts.leave();
      } else drafts.flush();
      const gone = new Promise((resolve) => program.once("exit", resolve));
      program.kill("SIGKILL");
      await gone;
    };
    return { test, end, write: drafts.flush, boxes: () => [...boxes] };
  };
  return { open, fake, folder };
}
const box = ({ test }: { readonly test: ReturnType<typeof createTestApp> }) => {
  const rows = test.screen.text().split("\n");
  const at = rows.findLastIndex((row) => row.includes("❯ "));
  return rows[at]!.split("❯ ")[1]!.trim();
};

it.each(["quit", "killed"] as const)(
  "a text that was sent does not come back from a second window, %s",
  async (how) => {
    const { open, fake } = computer();
    const [a, b] = [await open(), await open()];
    await a.test.play("<ctrl+n>Fix it once");
    await a.test.pass(500);
    a.write();
    await b.test.play("<ctrl+n>");
    // It is being written in the other window.
    expect(box(b)).toContain("Ask anything");
    await b.test.pass(500);
    await b.end(how);
    await a.test.play("<enter>");
    await a.test.pass(500);
    await a.end(how);
    const next = await open();
    await next.test.play("<ctrl+n>");
    expect(box(next)).toContain("Ask anything");
    expect(fake.overview.get().threads.filter(({ title }) => title === "Fix it once")).toHaveLength(
      1,
    );
  },
);

it.each(["quit", "killed"] as const)(
  "different texts of two windows both stay, one of them put aside, %s",
  async (how) => {
    const { open } = computer();
    const [a, b] = [await open(), await open()];
    await a.test.play("<ctrl+n>", "<ctrl+o>full access<enter>", "First text");
    await b.test.play("<ctrl+n>", "<ctrl+o>supervised<enter>", "Second text");
    for (const { test, write } of [a, b]) {
      await test.pass(500);
      write();
    }
    await a.end(how);
    await b.end(how);
    const next = await open();
    await next.test.play("<ctrl+n>");
    expect(next.test.screen.text()).toContain("Another window left a draft here too.");
    const texts = [box(next)];
    // What was chosen for one of them is not taken for the other.
    expect(next.test.screen.text()).toMatch(
      texts[0] === "First text" ? /Permissions +Full access/u : /Permissions +Supervised/u,
    );
    await next.test.play("<enter>");
    await next.test.pass(500);
    await next.test.play("<ctrl+n>");
    expect(next.test.screen.row(33)).toContain("^S take back");
    await next.test.play("<ctrl+s>");
    await next.test.pass(100);
    texts.push(box(next));
    expect(texts.toSorted()).toEqual(["First text", "Second text"]);
  },
);

it("what is typed for the next thread during a start stays with its window", async () => {
  const { open, fake } = computer();
  const [a, b] = [await open(), await open()];
  fake.fake.latency(400);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  ends.push(() => void vi.useRealTimers());
  await a.test.play("<ctrl+n>Sent<enter>", "Typed since");
  a.write();
  await b.test.play("<ctrl+n>");
  expect(box(b)).toContain("Ask anything");
  b.test.app.stop();
  b.write();
  await vi.advanceTimersByTimeAsync(2_000);
  await a.test.pass(500);
  expect(a.test.app.page().title().text).toBe("Sent");
  expect(box(a)).toBe("Typed since");
});

it.each(["quit", "killed"] as const)(
  "a file that was taken out does not come back, %s",
  async (how) => {
    const { open, folder } = computer();
    const picture = NodePath.join(folder, "foto.png");
    NodeFS.writeFileSync(picture, Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
    const a = await open();
    await a.test.play("<ctrl+n>");
    const [draft] = a.boxes();
    await draft!.attach({ path: picture });
    await a.test.pass(0);
    expect(a.test.screen.text()).toContain("foto.png");
    await a.test.play("<backspace><backspace>", "Without it");
    expect(a.test.screen.text()).not.toContain("foto.png");
    await a.test.pass(500);
    await a.end(how);
    const next = await open();
    await next.test.play("<ctrl+n>");
    expect(box(next)).toBe("Without it");
    expect(next.boxes()[0]!.attachments.get()).toEqual([]);
  },
);
