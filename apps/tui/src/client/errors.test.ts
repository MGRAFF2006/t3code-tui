import { expect, it } from "@effect/vitest";
import { errorSentence, nameThreads, hostProblem, hostSilence } from "./errors.ts";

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

it("says of refused access what to do, without a credential or an id", () => {
  const id = "1c2ef0e3-1111-4222-8333-444455556666";
  const said = (message: string) => errorSentence(new Error(message), "nas", "It failed.");
  for (const message of [
    `Connection credential bearer:${id} is unavailable.`,
    `Connection profile bearer:${id}:http://10.0.0.2:3773 is unavailable.`,
    "Could not authorize the environment request.",
    "The environment session was revoked.",
  ])
    expect(said(message)).toBe("nas no longer accepts this client. Sign in again or remove it.");
  expect(
    said(`This address now runs a different T3 Code install (${id}, not ${id}). Remove it.`),
  ).toBe("Another T3 Code answers at the address of nas. Connect it again.");
});

it("says the reason alone, without the address and the operation in front of it", () => {
  const said = (message: string) => errorSentence(new Error(message), "nas", "It failed.");
  const reason = "Pull request operation diff failed: The diff has too many files (300).";
  expect(said(reason)).toBe("The diff has too many files (300).");
  expect(
    said(
      `Failed to fetch remote environment endpoint http://10.0.0.2:3773/api/diff (PullRequestOperationError: ${reason}).`,
    ),
  ).toBe("The diff has too many files (300).");
});

it("says of a machine that is not there what people call it, without an address", () => {
  const said = (phase: "reconnecting" | "error", error: string) =>
    hostProblem("nas", { phase, error, traceId: null } as never, undefined);
  const silent =
    "Failed to fetch remote environment endpoint http://127.0.0.1:3780/ (TypeError: fetch failed).";
  expect(said("reconnecting", silent)).toBe("nas does not answer. T3 is trying again.");
  expect(said("error", silent)).toBe("nas does not answer.");
  expect(
    said("error", "Remote environment endpoint returned an invalid response from http://nas/."),
  ).toBe("nas answers, but not as T3 Code does.");
  expect(said("error", "The environment session was revoked.")).toContain("no longer accepts");
});

it("says of a machine that was set up anew the same over SSH as at an address", () => {
  const said = (error: string) =>
    hostProblem("nas", { phase: "error", error, traceId: null }, undefined);
  const words = "Another T3 Code answers at the address of nas. Connect it again.";
  expect(
    said("That host reaches nas, a different machine. Add it as its own machine instead."),
  ).toBe(words);
  expect(said("This address now runs a different T3 Code install (a, not b).")).toBe(words);
});

it("says why a machine may not answer without words for makers", () => {
  const why = (error: string | null, phase = "reconnecting", more = {}) =>
    hostSilence("nas", { phase, error, traceId: null, ...more } as never);
  const at = "http://127.0.0.1:3780/";
  expect(
    why(`Failed to fetch remote environment endpoint ${at} (TypeError: fetch failed).`),
  ).toMatch(/^Nothing answers at its address\./u);
  expect(why(`Remote environment endpoint ${at} timed out after 10000ms.`)).toMatch(
    /^Nothing came back in time\./u,
  );
  expect(why("nas did not respond during connection setup.")).toMatch(
    /^Nothing came back in time\./u,
  );
  expect(why(`Remote environment endpoint ${at} returned undeclared status 502.`)).toContain(
    "not as T3 Code does",
  );
  const socket = "nas could not establish a WebSocket connection.";
  expect(why(socket)).toContain("A proxy or a firewall in between");
  expect(
    hostProblem("nas", { phase: "reconnecting", error: socket, traceId: null }, undefined),
  ).toBe("nas answers, but no lasting connection comes up. T3 is trying again.");
  // Nothing failed, it waits for a person, or it refuses for good.
  expect(why(null)).toBeNull();
  expect(why("Approve this device.", "reconnecting", { awaitingApproval: true })).toBeNull();
  expect(why(socket, "error")).toBeNull();
});
