import { expect, it } from "vite-plus/test";
import { startProblem } from "./ssh-reason.ts";

const NOT_READY = "Remote T3 server did not become ready on 127.0.0.1:3774.\n";

it("says that a T3 Code is older than the data, in the words of its log", () => {
  const log = `${NOT_READY}[12:00:01] ERROR (#1): This T3 Code build does not support database migration 200_Mats. Its latest migration is 188. Start the build that wrote the database.\n`;
  expect(startProblem(log, "homelab-dev", "0.1.18")).toBe(
    "T3 Code 0.1.18 does not fit the data on homelab-dev and did not start. Its data is as it was. Start the one there that ran last. T3 says: This T3 Code build does not support database migration 200_Mats.",
  );
});

it("brings the end of the log without colours, codes to scan or keys", () => {
  const log = `${NOT_READY}\u001b[32mListening\u001b[39m\n  █ ▀▀ █\nPair at http://127.0.0.1:3774/pair#token=made-up-code\nError: disk full\n\n`;
  const said = startProblem(log, "pi", "0.1.18")!;
  expect(said).toContain("Error: disk full");
  expect(said).not.toContain("made-up-code");
  expect(startProblem(NOT_READY, "pi", "0.1.18")).toContain("its log says nothing");
});

it("leaves what SSH said to others", () => {
  expect(startProblem("ssh: connect to host pi port 22: Connection refused", "pi", "1")).toBeNull();
});
