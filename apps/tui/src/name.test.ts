// oxlint-disable effecttsgo/node-builtin-import -- reads the sources themselves
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { helpText } from "./app/arguments.ts";
import { COMMAND, NAME, OLD_COMMAND, REPOSITORY, REPOSITORY_NUMBER, UNOFFICIAL } from "./name.ts";

const app = NodePath.join(import.meta.dirname, "..");
const read = (file: string) => NodeFS.readFileSync(NodePath.join(app, file), "utf8");
const shown = NodeFS.readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(?:ts|txt)$/u.test(file) && !/\.test\.ts$|^name\.ts$/u.test(file))
  .map((file) => `src/${file}`);
/** Every line that somebody could see, without the comments of the code. */
const lines = [...shown, "README.md", "scripts/installer.sh"].flatMap((file) =>
  read(file)
    .replaceAll(/^\s*(?:\/\*\*?[\s\S]*?\*\/|\/\/.*)$/gmu, "")
    .split("\n")
    .map((line) => `${file}: ${line.trim()}`),
);

it("shows its old name only where that is meant", () => {
  const found = lines.filter((line) => line.includes(OLD_COMMAND));
  expect(found.filter((line) => !line.startsWith("README.md: "))).toEqual([]);
  // What it was called, how to come from there, and the folders that stay.
  expect(found).toHaveLength(2);
});

it("never takes the name of T3 Code for itself", () => {
  const own =
    /T3 Code (?:in the terminal|terminal|client|needs|ended|is not connected)|T3TUI (?!look)/u;
  expect(
    lines.filter((line) => own.test(line) && !line.includes("threads in the terminal")),
  ).toEqual([]);
  // As a whole text it is the server's: the row with its version, and the app on GitHub.
  const alone = lines.filter((line) => /["'`]T3 Code["'`]/u.test(line));
  expect(alone.map((line) => line.split(":")[0]).toSorted()).toEqual([
    "src/app/environments/machine.ts",
    "src/client/areas/forges/fake.ts",
    "src/client/areas/forges/fake.ts",
  ]);
});

it("says everywhere what it is called and that it is unofficial", () => {
  const installer = read("scripts/installer.sh");
  expect(installer).toContain(`\nname=${COMMAND}\n`);
  expect(installer).toContain(`\nrepository=${REPOSITORY}\n`);
  expect(installer).toContain(`\nnumber=${REPOSITORY_NUMBER}\n`);
  expect(installer).toContain(`{${COMMAND.toUpperCase()}_BIN:-`);
  expect(read("README.md")).toMatch(new RegExp(`^# ${NAME}\n`, "u"));
  for (const text of [installer, read("scripts/install.sh"), read("README.md"), helpText()])
    expect(text).toContain(UNOFFICIAL);
});
