import { expect, it } from "@effect/vitest";
import { plainly, withoutSecrets } from "./secrets.ts";

it("leaves secrets and the home folder out of a report", () => {
  const said = withoutSecrets(
    [
      "git push https://ada:hunter2@example.org/repo.git failed in /home/ada/work",
      'OPENAI_API_KEY="abc123def" node /Users/ada/run.js',
      "Authorization: Bearer abc.def-123",
      "token=ghp_0123456789abcdefghij and sk-proj-0123456789abcdef",
      "GET http://127.0.0.1:3773/pair#token=QWERTY",
      "POST http://127.0.0.1:3773/api/hooks/scheduled-task%3A1/hookkey failed",
    ].join("\n"),
  );
  for (const secret of [
    "hunter2",
    "ada",
    "abc123def",
    "abc.def",
    "ghp_",
    "sk-proj",
    "QWERTY",
    "hookkey",
  ])
    expect(said).not.toContain(secret);
  expect(said).toContain("example.org/repo.git failed in ~/work");
});

it("writes out what would change how a terminal shows a text", () =>
  expect(plainly("a\u001b]52;c;x\u0007b\u202ec\nd\te")).toBe(
    "a\\u{1b}]52;c;x\\u{7}b\\u{202e}c\nd\te",
  ));
