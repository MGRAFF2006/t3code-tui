// oxlint-disable effecttsgo/node-builtin-import -- runs the script as the other machine would
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { answerOf, FIND_SCRIPT, offerFor, readRemote } from "./remote.ts";

it("never offers a T3 Code that is older than the one that ran on the data", () => {
  const offer = (idleVersion: string | null, wrote: string | null) => {
    const { version, installs } = offerFor({ idleVersion, wrote }, "0.1.18");
    return [version, installs];
  };
  expect(offer(null, null)).toEqual(["0.1.18", true]);
  expect(offer(null, "0.1.17")).toEqual(["0.1.18", true]);
  expect(offer("0.1.17", "0.1.17")).toEqual(["0.1.17", false]);
  expect(offer(null, "0.1.19-nightly.20261230.1")).toEqual(["0.1.19-nightly.20261230.1", true]);
  expect(offer("0.1.18", "0.1.19")).toEqual(["0.1.19", true]);
  expect(offer("0.1.20", "0.1.19")).toEqual(["0.1.20", false]);
});

const STATUS = `{
  "Version": "1.98.0",
  "BackendState": "Running",
  "TailscaleIPs": ["100.80.1.2", "fd7a:115c:a1e0::1"],
  "Self": {
    "DNSName": "box.tail1234.ts.net.",
    "TailscaleIPs": ["100.80.1.2", "fd7a:115c:a1e0::1"],
    "Capabilities": ["https", "funnel"],
    "CapMap": { "https": null }
  },
  "CertDomains": ["box.tail1234.ts.net"],
  "Peer": null
}`;
const serveOf = (port: number) => `{
  "TCP": { "443": { "HTTPS": true } },
  "Web": { "box.tail1234.ts.net:443": { "Handlers": { "/": { "Proxy": "http://127.0.0.1:${port}" } } } }
}`;

/** The look at a machine where T3 Code runs, with its own `tailscale`. */
async function look(tailscale: (port: number) => string, greeting = "") {
  const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-look-"));
  const server = NodeHttp.createServer((_, response) => response.end("{}"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as NodeNet.AddressInfo;
  const files = {
    ".t3/userdata/server-runtime.json": `{"pid":${process.pid},"port":${port},"host":"127.0.0.1","origin":"http://127.0.0.1:${port}","serverVersion":"0.1.18"}`,
    "bin/tailscale": `#!/bin/sh\n${tailscale(port)}`,
  };
  try {
    for (const [name, text] of Object.entries(files)) {
      NodeFS.mkdirSync(NodePath.join(home, name, ".."), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(home, name), text, { mode: 0o755 });
    }
    const output = await new Promise<string>((resolve) => {
      const env = { HOME: home, PATH: `${home}/bin:/usr/bin:/bin` };
      const shell = NodeChildProcess.execFile("sh", ["-s"], { env }, (_, said) => resolve(said));
      // Nobody has to wait three seconds here for a Tailscale that hangs.
      shell.stdin!.end(FIND_SCRIPT.replace("{ sleep 3;", "{ sleep 0.3;"));
    });
    const said = greeting + output;
    return { port, answer: answerOf(said, "ours"), remote: readRemote(said) };
  } finally {
    server.close();
    NodeFS.rmSync(home, { recursive: true });
  }
}
const prints = (port: number) =>
  `[ "$1" = serve ] && cat <<'J' || cat <<'K'\n${serveOf(port)}\nJ\n${STATUS}\nK\n`;

it("T3 only gets the line meant for it, whatever Tailscale and the login shell print", async () => {
  const { port, answer, remote } = await look(prints, '{"remotePort":1}\nWelcome {to} the box');
  expect(JSON.parse(answer)).toEqual({ remotePort: port, serverKind: "external" });
  expect(remote).toMatchObject({ state: "runs", version: "0.1.18" });
  expect(remote?.addresses).toEqual(["https://box.tail1234.ts.net"]);
});

it("Tailscale that refuses or hangs does not hold up the look", async () => {
  const refused = await look(() => "echo 'Access denied: status access denied' >&2; exit 1");
  expect(JSON.parse(refused.answer)).toMatchObject({ remotePort: refused.port });
  expect(FIND_SCRIPT).toContain("{ sleep 3;");
  const hangs = await look(() => "trap '' TERM; sleep 60; sleep 60");
  expect(JSON.parse(hangs.answer)).toMatchObject({ remotePort: hangs.port });
  expect(hangs.remote?.addresses).toEqual([]);
});

it("of T3's own script the last line is the answer", () => {
  expect(answerOf('{"a":1}\nInstalling {x}\n{"remotePort":3}\n', "of T3")).toBe(
    '{"remotePort":3}\n',
  );
  expect(answerOf("T3 Code does not run there.\n", "ours")).toBe("");
});
