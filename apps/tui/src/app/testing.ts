/** The whole program on a screen in memory, with the made-up data and a clock that only moves when told to. */
import { createFakeClient, FAKE_NOW, type FakeClient } from "../client/fake.ts";
import type { TerminalEvent } from "../term/types.ts";
import { createTestScreen, key, type TestScreen } from "../ui/testing.ts";
import type { Settings, SettingsFile } from "./settings.ts";
import { settingsInMemory } from "./settings.ts";
import { lateOnesOpened } from "./open-late.ts";
import { STEADY_MS } from "./threads/steady.ts";
import { WAIT_MS } from "./shell/words.ts";
import { origin } from "../origin.ts";
import { createApp, type RunningApp } from "./shell/app.ts";

// The stored screens show local times.
process.env.TZ = "Europe/Berlin";

export interface TestApp {
  readonly app: RunningApp;
  readonly client: FakeClient;
  readonly screen: TestScreen;
  /** `<ctrl+k>` is a key, everything else is typed. Results of actions have arrived afterwards. */
  readonly play: (...steps: ReadonlyArray<string>) => Promise<void>;
  readonly send: (event: TerminalEvent) => Promise<void>;
  readonly pass: (milliseconds: number) => Promise<void>;
  readonly settings: () => Settings;
  readonly file: SettingsFile;
  readonly hasQuit: () => boolean;
}

/** Everything that answers at once has answered. The fake needs no timers for that. */
async function answered(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
  await lateOnesOpened();
}

export function createTestApp(
  options: {
    readonly size?: readonly [columns: number, rows: number];
    readonly settings?: Partial<Settings>;
    readonly client?: FakeClient;
    /** What an earlier run left on the disk. */
    readonly file?: SettingsFile;
    readonly folder?: string;
    /** Otherwise a mistake is thrown on, so that no test passes over one. */
    readonly note?: (cause: unknown) => string | null;
    /** False: nobody has touched the bar yet. */
    readonly fromTop?: boolean;
    readonly screen?: Partial<Parameters<typeof createTestScreen>[0]>;
  } = {},
): TestApp {
  const [columns, rows] = options.size ?? [80, 24];
  const screen = createTestScreen({ columns, rows, ...options.screen });
  const client = options.client ?? createFakeClient();
  const settings = options.file ?? settingsInMemory(options.settings);
  const timers = new Set<{
    readonly from: number;
    readonly at: number;
    readonly run: () => void;
  }>();
  // The first seconds are over: machines that are away show it.
  let now = FAKE_NOW - STEADY_MS;
  let quit = false;
  /** Every way into the program says whose it is, and what is called back says that it may come anyway. */
  let unsaid: Error | null = null;
  const said = () => {
    const mistake = unsaid;
    unsaid = null;
    if (mistake !== null) throw mistake;
  };
  const app = createApp({
    terminal: screen.terminal,
    renderer: screen.renderer,
    client,
    settings,
    folder: options.folder ?? null,
    note:
      options.note ??
      ((cause) => {
        throw cause;
      }),
    unsaid: (how) => {
      unsaid ??= new Error(
        `Something opens that was ${how}. Await it, or say app.anyway (src/origin.ts).`,
      );
    },
    quit: () => {
      quit = true;
    },
    clock: {
      now: () => now,
      later: (milliseconds, run) => {
        const timer = { from: now, at: now + milliseconds, run };
        timers.add(timer);
        return () => timers.delete(timer);
      },
    },
  });
  app.overview();
  now = FAKE_NOW;
  for (const timer of timers)
    if (timer.at <= now) {
      timers.delete(timer);
      timer.run();
    }
  // Somebody moved it, so it stays where it is while threads come and go.
  if (options.fromTop !== false) screen.send(key("home"));
  const drawn = async () => {
    await answered();
    screen.advance(100);
    said();
  };
  const pass = async (milliseconds: number) => {
    const end = now + milliseconds;
    for (;;) {
      const next = [...timers].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers.delete(next);
      now = Math.max(now, next.at);
      next.run();
      await drawn();
    }
    now = end;
    await drawn();
  };
  /** A test that opens something itself is no key. */
  const bySelf =
    <Given extends ReadonlyArray<unknown>>(run: (...given: Given) => void) =>
    (...given: Given): void => {
      if (origin() === undefined) app.anyway(() => run(...given));
      else run(...given);
    };
  const own: RunningApp = {
    ...app,
    open: bySelf(app.open),
    push: bySelf(app.push),
    openThread: bySelf(app.openThread),
    toList: bySelf(app.toList),
    closeSheets: bySelf(app.closeSheets),
  };
  return {
    app: own,
    client,
    screen,
    settings: settings.read,
    file: settings,
    hasQuit: () => quit,
    pass,
    send: async (event) => {
      screen.send(event);
      await drawn();
    },
    play: async (...steps) => {
      for (const step of steps) {
        for (const part of step.split(/(<[^<>]+>)/u)) {
          if (part === "") continue;
          if (part === "<wait>") {
            await pass(WAIT_MS);
            continue;
          }
          if (/^<.+>$/u.test(part)) screen.send(key(part.slice(1, -1)));
          else screen.type(part);
          await drawn();
        }
        // One step is typed without a pause. After it a letter that waits for the next one is meant.
        if ([...timers].some(({ from, at }) => from === now && at === now + WAIT_MS))
          await pass(WAIT_MS);
      }
    },
  };
}
