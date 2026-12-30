// The Ghostty core asks for its WebAssembly as Vite does, `x.wasm?url`, and fetches it. Bun knows neither.
import * as NodePath from "node:path";

/** Puts the file into the program and gives its address. */
export const wasmUrls = {
  name: "wasm-urls",
  setup(build) {
    build.onResolve({ filter: /\.wasm\?url/ }, ({ path: wanted, importer }) => ({
      path: NodePath.resolve(NodePath.dirname(importer), wanted.replace(/\?.*$/, "")),
      namespace: "wasm-url",
    }));
    build.onLoad({ filter: /.*/, namespace: "wasm-url" }, ({ path: file }) => ({
      loader: "js",
      contents: `import file from ${JSON.stringify(file)} with { type: "file" };
import { pathToFileURL } from "node:url";
import * as NodePath from "node:path";
export default pathToFileURL(NodePath.resolve(import.meta.dirname, file)).href;`,
    }));
  },
};
