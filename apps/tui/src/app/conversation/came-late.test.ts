/** Answers that come after somebody went on: they open nothing there, and leave what is typed alone. */
import { expect, it } from "vite-plus/test";
import type { ThreadHandle } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";

/** One method of every thread waits until `answer` is called. */
const slow = <Name extends "canRewind" | "send" | "reveal">(name: Name, result?: unknown) => {
  const { client } = createTestApp();
  const waiting: Array<() => void> = [];
  const test = createTestApp({
    size: [120, 40],
    client: {
      ...client,
      open: (ref) => {
        const handle = client.open(ref);
        const own = handle[name] as (...args: ReadonlyArray<unknown>) => Promise<unknown>;
        return {
          ...handle,
          [name]: (...args: ReadonlyArray<unknown>) =>
            new Promise((resolve) => waiting.push(() => resolve(result ?? own(...args)))),
        } as ThreadHandle;
      },
    },
  });
  const answer = async () => {
    await soon(async () => {
      await test.pass(10);
      expect(waiting.length).toBeGreaterThan(0);
    });
    for (const go of waiting.splice(0)) go();
    await test.pass(100);
  };
  const draftOf = () => client.open(test.app.page().thread!()!).draft.get();
  return { test, client, answer, draftOf };
};

it("does not turn what is typed into the words to find when an old message is loaded", async () => {
  const { test, client, answer, draftOf } = slow("reveal");
  await test.play("<ctrl+k>golden<enter>");
  const ref = test.app.page().thread!()!;
  const message = client
    .open(ref)
    .get()
    .entries.flatMap((entry) => (entry.kind === "message" ? [entry] : []))[0]!;
  await test.play("<ctrl+k>nightly<enter>");
  test.app.openThread(ref, { find: { text: "the", messageId: message.id } });
  await test.play("Look at");
  await answer();
  await test.play(" the clock");
  expect(draftOf()).toBe("Look at the clock");
  expect(test.screen.text()).toContain("is loaded now.");
});

it("does not begin to edit an earlier message when somebody writes something else by then", async () => {
  const { test, answer, draftOf } = slow("canRewind", { files: false });
  await test.play("<ctrl+k>golden<enter>", "<escape>", "p", "e");
  await test.play("<tab>", "New words");
  await answer();
  await test.play("!");
  expect(draftOf()).toBe("New words!");
});

it("puts a refused message before what was typed in the thread since it was opened anew", async () => {
  const { test, client, answer } = slow("send", { ok: false, message: "T3 did not take it." });
  await test.play("<ctrl+k>golden<enter>", "First<enter>");
  const page = test.app.page();
  const ref = page.thread!()!;
  client.open(ref).draft.set("");
  page.close?.();
  client.open(ref).draft.set("Typed since");
  await answer();
  expect(client.open(ref).draft.get()).toBe("First\n\nTyped since");
});
