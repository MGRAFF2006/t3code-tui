/**
 * `t3-tui`: opens the terminal, paints what the last run saved, then connects. Only what the first screen needs is
 * loaded before it.
 */
// oxlint-disable effecttsgo/global-console, effecttsgo/global-timers -- the outermost layer
import { readArguments, HELP } from "./app/arguments.ts";
import { licenses, version } from "./about.ts";

const given = readArguments(process.argv.slice(2));

if (given.kind === "help") console.log(HELP);
else if (given.kind === "version") console.log(version);
else if (given.kind === "licenses") console.log(licenses);
else if (given.kind === "wrong") {
  console.error(given.message);
  process.exitCode = 2;
} else if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(
    "T3 Code needs a terminal to draw in, but its input or output goes somewhere else.\nStart `t3-tui` without a pipe. Over SSH use `ssh -t HOST t3-tui`.",
  );
  process.exitCode = 1;
} else await start(given);

async function start({ thread, pair, demo }: Extract<typeof given, { kind: "run" }>) {
  const [{ openTerminal }, { createRenderer }, { createApp }, settings] = await Promise.all([
    import("./term/terminal.ts"),
    import("./ui/renderer.ts"),
    import("./app/shell/app.ts"),
    import("./app/settings.ts"),
  ]);
  const { client, clock } =
    demo === null
      ? {
          client: (await import("./client/index.ts")).createClient(),
          clock: {
            now: Date.now,
            later: (milliseconds: number, run: () => void) => {
              const timer = setTimeout(run, milliseconds);
              return () => clearTimeout(timer);
            },
          },
        }
      : (await import("./app/demo.ts")).demoClient(demo);

  const terminal = openTerminal();
  const renderer = createRenderer(terminal);
  let leaving = false;
  const app = createApp({
    terminal,
    renderer,
    client,
    clock,
    settings: demo === null ? settings.settingsFile() : settings.settingsInMemory(),
    folder: process.cwd(),
    quit: () => {
      if (leaving) return;
      leaving = true;
      app.stop();
      renderer.stop();
      terminal.restore();
      // Drafts are saved by then. A server that does not answer must not keep the shell waiting.
      setTimeout(() => process.exit(0), 1_500).unref();
      void client.close().finally(() => process.exit(0));
    },
  });
  const [{ connectAtStart, firstThread }, { loadMatching }] = await Promise.all([
    import("./app/connect/start.ts"),
    import("./app/matching.ts"),
  ]);
  if (thread !== null) (await import("./app/open-thread.ts")).openWhenKnown(app, thread);
  await connectAtStart(app, pair);
  if (thread === null) firstThread(app);
  await loadMatching();
}
