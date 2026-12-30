import { expect, it } from "@effect/vitest";
import { withoutSecrets } from "./report.ts";

it("leaves secrets and the home folder out of a report", () => {
  const said = withoutSecrets(
    [
      "git push https://ada:hunter2@example.org/repo.git failed in /home/ada/work",
      'OPENAI_API_KEY="abc123def" node /Users/ada/run.js',
      "Authorization: Bearer abc.def-123",
      "token=ghp_0123456789abcdefghij and sk-proj-0123456789abcdef",
      "GET http://127.0.0.1:3773/pair#token=QWERTY",
    ].join("\n"),
  );
  for (const secret of ["hunter2", "ada", "abc123def", "abc.def", "ghp_", "sk-proj", "QWERTY"])
    expect(said).not.toContain(secret);
  expect(said).toContain("example.org/repo.git failed in ~/work");
});
