// oxlint-disable effecttsgo/node-builtin-import -- a real listening process is the subject
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished } from "@effect/vitest";
import { clientFolders } from "./files.ts";
import { findLocalServer, t3Home } from "./local.ts";
import { canCheckProcesses, ownerCommands, processProblem } from "./local-process.ts";

it.skipIf(!canCheckProcesses())(
  "trusts only the process that wrote the state and owns the port",
  async () => {
    const server = NodeHttp.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as NodeNet.AddressInfo;
    const running = {
      origin: `http://127.0.0.1:${port}`,
      pid: process.pid,
      startedAt: "2100-01-01T00:00:00.000Z",
      version: null,
    };
    expect(processProblem(running)).toBeNull();
    expect(processProblem({ ...running, origin: "http://127.0.0.1:1" })).toBe("another process");
    // The id was reused: this process started after the state was written.
    expect(processProblem({ ...running, startedAt: "2020-01-01T00:00:00.000Z" })).toBe(
      "another process",
    );
    expect(processProblem({ ...running, pid: 1 })).toBe("not yours");
    server.close();
  },
);

it("finds nothing of the person who runs the tests: no server, no settings, no credentials", async () => {
  const { homedir } = NodeOS.userInfo();
  for (const folder of [t3Home(), NodeOS.homedir(), ...Object.values(clientFolders())]) {
    expect(folder.startsWith(homedir)).toBe(false);
    expect(NodeFS.existsSync(folder)).toBe(false);
  }
  expect(await findLocalServer(t3Home())).toMatchObject({ ok: false });
  // Nor one of their programs to start.
  const folders = process.env.PATH!.split(NodePath.delimiter);
  for (const name of ["t3", "claude", "codex"])
    expect(folders.filter((folder) => NodeFS.existsSync(NodePath.join(folder, name)))).toEqual([]);
});

it("never runs a `t3` from PATH or one that anybody may write", () => {
  const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-home-"));
  onTestFinished(() => NodeFS.rmSync(home, { recursive: true, force: true }));
  const command = NodePath.join(home, "bin", "t3");
  NodeFS.mkdirSync(NodePath.dirname(command));
  NodeFS.writeFileSync(command, "#!/bin/sh\n");
  NodeFS.chmodSync(command, 0o755);
  const server = {
    home,
    environmentId: "env",
    origin: "http://127.0.0.1:1",
    pid: 0,
    startedAt: "",
    version: "1",
  };
  const path = process.env.PATH;
  process.env.PATH = NodePath.dirname(command);
  try {
    expect(ownerCommands({ ...server, home: "/nonexistent" })).toEqual([]);
    expect(ownerCommands(server)).toEqual([{ file: command, args: [] }]);
    NodeFS.chmodSync(command, 0o777);
    expect(ownerCommands(server)).toEqual([]);
  } finally {
    process.env.PATH = path;
  }
});
