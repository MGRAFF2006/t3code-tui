// oxlint-disable effecttsgo/node-builtin-import -- the installer is a shell script, tried against a GitHub on this computer
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeZlib from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { COMMAND, REPOSITORY, REPOSITORY_NUMBER } from "./name.ts";
import { newestVersion } from "./update.ts";

const PUBLISHED = `/${REPOSITORY}/published/apps/tui/package.json`;
const API = `/repositories/${REPOSITORY_NUMBER}/releases`;
let home = "";
let server: NodeHttp.Server;
/** What GitHub gives out. Everything else is not there. `asked` are the questions that came. */
let files = new Map<string, string | Buffer | { readonly refused: number }>();
let asked: Array<string> = [];

const program = (version: string) => `#!/bin/sh\necho ${version}+abc\n`;
const installed = () => NodePath.join(home, ".local/bin", COMMAND);
const origin = () => {
  const address = server.address();
  return `http://127.0.0.1:${typeof address === "object" ? address?.port : ""}`;
};

/** A release with its files, as the branch and the API name it. */
function publish(version: string): void {
  const place = `/${REPOSITORY}/releases/download/tui-v${version}`;
  const packed = NodeZlib.gzipSync(program(version));
  const sum = NodeCrypto.createHash("sha256").update(packed).digest("hex");
  const names = ["linux-x64", "linux-x64-baseline", "linux-arm64"].map(
    (system) => `${COMMAND}-${system}.gz`,
  );
  for (const name of names) files.set(`${place}/${name}`, packed);
  files.set(`${place}/SHA256SUMS`, names.map((name) => `${sum}  ${name}\n`).join(""));
  files.set(PUBLISHED, JSON.stringify({ name: "@t3tools/tui", version }, null, 2));
  files.set(
    API,
    JSON.stringify([
      {
        tag_name: `tui-v${version}`,
        assets: [{ browser_download_url: `https://github.com${place}/SHA256SUMS` }],
      },
    ]),
  );
}

const install = () =>
  new Promise<{ readonly code: number | null; readonly said: string }>((resolve) => {
    const child = NodeChildProcess.spawn(
      "sh",
      [NodePath.join(import.meta.dirname, "../scripts/installer.sh")],
      {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          [`${COMMAND.toUpperCase()}_SERVER`]: origin(),
        },
      },
    );
    let said = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (part: Buffer) => (said += part.toString()));
    child.on("close", (code) => resolve({ code, said }));
  });

beforeEach(async () => {
  home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-update-"));
  files = new Map();
  asked = [];
  server = NodeHttp.createServer((request, response) => {
    const path = (request.url ?? "").split("?")[0]!;
    asked.push(path);
    const file = files.get(path) ?? { refused: 404 };
    if (typeof file === "object" && "refused" in file) response.writeHead(file.refused).end();
    else response.end(file);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv(`${COMMAND.toUpperCase()}_SERVER`, origin());
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
  NodeFS.rmSync(home, { recursive: true });
});

it("installs and finds the newest version while GitHub's API refuses", async () => {
  publish("0.3.0");
  files.set(API, { refused: 403 });
  expect(await install()).toMatchObject({ code: 0 });
  expect(NodeFS.readFileSync(installed(), "utf8")).toBe(program("0.3.0"));
  expect(await newestVersion()).toBe("0.3.0");
  expect(asked).not.toContain(API);
});

it("asks the API when the branch cannot be read, and says why when that refuses too", async () => {
  publish("0.3.0");
  files.delete(PUBLISHED);
  expect(await install()).toMatchObject({ code: 0 });
  expect(await newestVersion()).toBe("0.3.0");
  files.set(API, { refused: 403 });
  const { code, said } = await install();
  expect(code).toBe(1);
  expect(said).toContain("GitHub refused with 403.");
  expect(await newestVersion()).toBe(null);
});

it("never goes back when GitHub still names the version before, and leaves a test version behind", async () => {
  publish("0.3.0-beta.2");
  await install();
  publish("0.3.0");
  expect((await install()).said).toContain("from 0.3.0-beta.2 to 0.3.0.");
  publish("0.2.9");
  expect((await install()).said).toContain("0.3.0 stays");
  expect(NodeFS.readFileSync(installed(), "utf8")).toBe(program("0.3.0"));
});

it("changes nothing when the files of the version are not there or damaged", async () => {
  publish("0.3.0");
  await install();
  files.set(PUBLISHED, JSON.stringify({ version: "0.3.1" }, null, 2));
  expect(await install()).toMatchObject({ code: 1 });
  publish("0.3.2");
  for (const name of files.keys())
    if (name.endsWith(".gz")) files.set(name, NodeZlib.gzipSync(program("9.9.9")));
  expect((await install()).said).toContain("its checksum is wrong");
  expect(NodeFS.readFileSync(installed(), "utf8")).toBe(program("0.3.0"));
});
