/** For tests that wait for real work, such as a file, a program or a module that loads. */
import { vi } from "vite-plus/test";

// While a build runs beside the tests such work can take many seconds. A test that fails then says nothing about the program.
vi.setConfig({ testTimeout: 60_000 });

/** Tries again until it holds. */
export const soon = <A>(check: () => A | Promise<A>): Promise<A> =>
  vi.waitFor(check, { timeout: 30_000 });
