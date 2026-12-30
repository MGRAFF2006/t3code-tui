/**
 * Takes the keyboard, opens the terminal, paints what the last run saved, then connects. Only what the first
 * screen needs is loaded before it.
 */
// oxlint-disable effecttsgo/global-console, effecttsgo/global-timers, effecttsgo/node-builtin-import -- the outermost layer
import * as NodePath from "node:path";
import { licenses, version } from "./about.ts";
import { type Command, helpText, readArguments } from "./app/arguments.ts";
import { installedCommand, ownCommand, watchForUpdate } from "./update.ts";
import { COMMAND, NAME } from "./name.ts";
import { runAs } from "./origin.ts";

const code = await ownCommand(process.argv.slice(2));
if (code !== null) process.exit(code);

const given = readArguments(process.argv.slice(2));

if (given.kind === "help") console.log(helpText());
else if (given.kind === "version") console.log(version);
else if (given.kind === "licenses") console.log(licenses);
else if (given.kind === "wrong") {
  console.error(given.message);
  process.exitCode = 2;
} else if (given.kind === "command") process.exit(await withoutScreen(given));
else if (given.kind === "window")
  process.exitCode = (await import("./app/desktop/window.ts")).openWindow(given.rest);
else if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(
    `${NAME} needs a terminal to draw in, but its input or output goes somewhere else.\nStart \`${COMMAND}\` without a pipe. Over SSH use \`ssh -t HOST ${COMMAND}\`.`,
  );
  process.exitCode = 1;
} else {
  // Keys typed while the program loads are kept by the system and read by the first screen, not by the shell.
  process.stdin.setRawMode(true);
  try {
    await start(given);
  } catch (error) {
    process.stdin.setRawMode(false);
    throw error;
  }
}

async function withoutScreen(command: Command): Promise<number> {
  const [{ runCommand }, { createClient }] = await Promise.all([
    import("./app/commands/run.ts"),
    import("./client/index.ts"),
  ]);
  const client = createClient();
  try {
    return await runCommand(command, {
      client,
      folder: process.cwd(),
      print: console.log,
      tell: console.error,
      input: async () => (await import("node:stream/consumers")).text(process.stdin),
      later: (milliseconds, run) => {
        const timer = setTimeout(run, milliseconds);
        return () => clearTimeout(timer);
      },
    });
  } finally {
    await client.close();
  }
}

async function start({
  thread,
  folder,
  pair,
  demo,
  usualKeys,
  plain,
}: Extract<typeof given, { kind: "run" }>) {
  const [
    { openTerminal },
    { createRenderer },
    { createApp },
    settings,
    { keepLastWords, keepMistake },
    { clientFolders },
  ] = await Promise.all([
    import("./term/terminal.ts"),
    import("./ui/renderer.ts"),
    import("./app/shell/app.ts"),
    import("./app/settings.ts"),
    import("./app/last-words.ts"),
    import("./client/files.ts"),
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

  if (demo === null) keepLastWords(clientFolders().state, version);
  // The terminal remembers how it finds the keyboard and leaves it so, therefore as the shell had it.
  process.stdin.setRawMode(false);
  const terminal = openTerminal();
  const renderer = createRenderer(terminal);
  let leaving = false;
  const file =
    demo === null
      ? settings.settingsFile(undefined, usualKeys)
      : settings.settingsInMemory(demo === "first" ? {} : { symbols: "plain" });
  const app = createApp({
    terminal,
    renderer,
    client,
    clock,
    settings: file,
    folder: folder === null ? process.cwd() : NodePath.resolve(folder),
    // The made-up data leaves nothing behind.
    ...(demo === null && {
      note: (cause: unknown) => keepMistake(clientFolders().state, version, cause),
    }),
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
  (await import("./term/lifecycle.ts")).outliveRejections(app.broke);
  // What the start opens nobody has pressed a key for.
  await runAs("anyway", async () => {
    const [
      { connectAtStart, firstThread },
      { loadMatching },
      { askWhenListed },
      { answerSshQuestions },
    ] = await Promise.all([
      import("./app/connect/start.ts"),
      import("./app/matching.ts"),
      import("./app/preferences/symbols.ts"),
      import("./app/environments/ssh.ts"),
    ]);
    if (thread !== null) {
      // What an editor had of its message has to be there before it opens.
      (await import("./app/files/rescue.ts")).rescueTexts(app);
      (await import("./app/open-thread.ts")).openWhenKnown(app, thread);
    }
    // Saved machines connect right away, and SSH may ask for a password then.
    answerSshQuestions(app);
    await connectAtStart(app, pair);
    if (folder !== null)
      (await import("./app/open-thread.ts")).openFolder(app, NodePath.resolve(folder));
    else if (thread === null) firstThread(app);
    if (file.problem !== null) app.whenQuiet(file.problem);
    if (plain) app.change({ plain: true });
    if (usualKeys) app.whenQuiet("The usual keys hold this time. “Change keys” in ^K shows yours.");
    (await import("./app/files/waiting.ts")).noteUnsaved(app);
    if (demo === null) (await import("./app/voice/recorder.ts")).clearRecordings(app.kept);
    askWhenListed(app);
    (await import("./app/connect/in-clear.ts")).askAboutClear(app);
    await loadMatching();
    const program = demo === null ? installedCommand() : null;
    if (program !== null)
      void import("./app/desktop/entry.ts")
        .then(({ renewEntry }) => renewEntry(program))
        .catch(() => {});
    watchForUpdate({
      enabled: demo === null && app.settings().updateCheck,
      onNewer: (newest) =>
        app.whenQuiet(`Version ${newest} is there. \`${COMMAND} update\` brings it.`),
    });
  });
}
