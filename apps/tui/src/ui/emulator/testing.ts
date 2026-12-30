// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- hands the test runner a file it only knows as an address
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const VENDOR = NodePath.resolve(
  import.meta.dirname,
  "../../../../../packages/terminal-ghostty/src/vendor",
);

/** Lets the Ghostty core load in tests, where its files have addresses of a web server that is not there. */
export function serveEmulator(): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const name = /([\w-]+\.wasm)/.exec(String(input))?.[1];
    return name === undefined
      ? real(input, init)
      : new Response(NodeFS.readFileSync(NodePath.join(VENDOR, name)));
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}
