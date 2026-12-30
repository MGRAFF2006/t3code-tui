// oxlint-disable effecttsgo/node-builtin-import -- only for a program that runs from its source files
/**
 * Lets `node src/main.ts` and `bun src/main.ts` load the Ghostty core. It is written for Vite: its imports have no
 * endings, and its WebAssembly is an address. The built program and tests bring their own answer to that.
 */
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeURL from "node:url";

const WASM = /\.wasm\?url/;
const CORE = /\/terminal-ghostty\/src\//;

interface BunBuild {
  onResolve(
    options: { readonly filter: RegExp },
    run: (file: { readonly path: string; readonly importer: string }) => object,
  ): void;
  onLoad(
    options: { readonly filter: RegExp; readonly namespace: string },
    run: (file: { readonly path: string }) => object,
  ): void;
}
interface BunRuntime {
  plugin(plugin: { readonly name: string; setup(build: BunBuild): void }): void;
}

/** Node cannot fetch files, so the module is the file itself. */
const moduleFor = (file: string) =>
  `export default "data:application/wasm;base64,${NodeFS.readFileSync(file).toString("base64")}";`;

let taught = false;

export function teachImports(): void {
  if (taught) return;
  taught = true;
  const bun = (globalThis as { readonly Bun?: BunRuntime }).Bun;
  if (bun !== undefined) {
    bun.plugin({
      name: "ghostty-source",
      setup(build) {
        build.onResolve({ filter: WASM }, ({ path, importer }) => ({
          path: NodeURL.fileURLToPath(
            new URL(path.replace(/\?.*$/, ""), NodeURL.pathToFileURL(importer)),
          ),
          namespace: "ghostty-wasm",
        }));
        build.onLoad({ filter: /.*/, namespace: "ghostty-wasm" }, ({ path }) => ({
          loader: "js",
          contents: moduleFor(path),
        }));
      },
    });
    return;
  }
  // Tests run through Vite, where these hooks never see the core.
  NodeModule.registerHooks({
    resolve(name, context, next) {
      const parent = context.parentURL ?? "";
      if (!CORE.test(parent)) return next(name, context);
      if (WASM.test(name))
        return { url: new URL(name, parent).href, format: "module", shortCircuit: true };
      return next(/^\.\.?\/.*\/?[^./]+$/.test(name) ? `${name}.ts` : name, context);
    },
    load(url, context, next) {
      if (!WASM.test(url)) return next(url, context);
      return {
        format: "module",
        shortCircuit: true,
        source: moduleFor(NodeURL.fileURLToPath(url.replace(/\?.*$/, ""))),
      };
    },
  });
}
