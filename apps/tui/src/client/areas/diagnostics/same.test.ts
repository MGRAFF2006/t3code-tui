import { expect, it } from "vite-plus/test";
import { inWords, sameFailures, sameWarnings, stepInWords } from "./same.ts";

it("makes one failure of the steps it went through, and says it without the names of errors", () => {
  const cause = "TextGenerationError: Text generation failed: Codex CLI command failed\n  at x";
  const other = "~effect/rpc/RpcClientError: RpcClientDefect: ACP protocol terminated.";
  const failures = sameFailures([
    { id: "1", name: "session/prompt", cause: other, count: 111, lastAt: 9 },
    { id: "2", name: "runCodexJson", cause, count: 507, lastAt: 3 },
    { id: "3", name: "TextGeneration.generate", cause, count: 507, lastAt: 5 },
  ]);
  expect(failures.map(({ name, count, lastAt }) => [name, count, lastAt])).toEqual([
    ["runCodexJson, TextGeneration.generate", 507, 5],
    ["session/prompt", 111, 9],
  ]);
  expect(inWords(cause)).toBe("Text generation failed: Codex CLI command failed");
  expect(inWords(other)).toBe("ACP protocol terminated.");
  expect(inWords("PlatformError: NotFound: ChildProcess.spawn (tailscale status --json)")).toBe(
    "A program is not there: tailscale",
  );
});

it("counts a warning that comes again, but not together with an error", () => {
  const said = (id: string, level: string) => ({ id, level, message: "Slow.", at: 1 });
  expect(
    sameWarnings([said("1", "warning"), said("2", "error"), said("3", "warning")]).map(
      ({ id, count }) => [id, count],
    ),
  ).toEqual([
    ["1", 2],
    ["2", 1],
  ]);
});

it.each([
  ["ws.rpc.pullRequests.checks", "Pull requests: checks"],
  ["ProjectionStoreV2.getShell", "Projection: get shell"],
  ["sqlite", "Sqlite"],
  ["GET", "Web request (GET)"],
  ["session/prompt", "session/prompt"],
])("says %s in words", (name, words) => expect(stepInWords(name)).toBe(words));
