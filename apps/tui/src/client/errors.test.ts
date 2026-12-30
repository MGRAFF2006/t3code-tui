import { expect, it } from "@effect/vitest";
import { errorSentence, nameThreads } from "./errors.ts";

it("names a thread in T3's refusal by its title and shows no id of any kind", () => {
  const id = "6493a10f-1111-4222-8333-444455556666";
  const child = `thread:delegated-task:command%3Amcp%3A${id}%3Adelegate-task%3A${id}`;
  nameThreads((threadId) => (threadId === id ? "Fix the clock" : null));
  const said = (message: string) => errorSentence(new Error(message), "box", "It failed.");
  try {
    expect(said(`Thread ${id} has a queued message.`)).toBe(
      "“Fix the clock” has a queued message.",
    );
    expect(said(`Cannot pin a child of thread "${id}"`)).toBe(
      "Cannot pin a child of “Fix the clock”.",
    );
    expect(said(`Thread ${child} is running.`)).toBe("This thread is running.");
    expect(said(`Run run:thread:${encodeURIComponent(child)}:ordinal:3 is over.`)).toBe(
      "This turn is over.",
    );
  } finally {
    nameThreads(() => null);
  }
});
