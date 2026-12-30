/** What this computer knows of us outside of a terminal: the menu, links, the command `t3`, the background. */
import * as NodeOS from "node:os";
import { formRow } from "../../ui/blocks/sheet.ts";
import { installedCommand } from "../../update.ts";
import { openHere } from "../browse.ts";
import type { Action, App, PickRow } from "../types.ts";
import {
  ENTRY,
  giveLinksBack,
  type LinkProgram,
  linkProgram,
  nameOf,
  readEntry,
  removeEntry,
  run,
  takeLinks,
  writeEntry,
} from "./entry.ts";
import { programPath } from "./window.ts";
import { COMMAND, NAME } from "../../name.ts";

const INSTALL = "curl -fsSL https://t3.codes/install.sh | sh";
const short = (path: string) => path.replace(NodeOS.homedir(), "~");

interface Command {
  readonly path: string;
  /** null: it is there and does not start. */
  readonly version: string | null;
  /** In T3's own words. null when it does not say. */
  readonly service: string | null;
}

async function lookForCommand(): Promise<Command | null> {
  const path = programPath("t3");
  if (path === null) return null;
  const [version, service] = await Promise.all([
    run(path, ["--version"]),
    // It asks the system, which can take seconds.
    run(path, ["service", "status"], 20_000),
  ]);
  return {
    path,
    version: version === null ? null : (/\d+\.\d+\.\d\S*/u.exec(version)?.[0] ?? version),
    service: /Status:\s*(.+)/u.exec(service ?? "")?.[1]?.trim() ?? null,
  };
}

function openThisComputer(app: App): void {
  const program = installedCommand();
  const isDesktop = openHere();
  let links: LinkProgram | null | undefined;
  let command: Command | null | undefined;
  const look = () => {
    void linkProgram().then((found) => {
      links = found;
      app.redraw("data");
    });
  };
  look();
  void lookForCommand().then((found) => {
    command = found;
    app.redraw("data");
  });

  /** Whether it stands in a file of the desktop now. Everything there can be read-only or full. */
  const change = async (work: () => Promise<string>) => {
    try {
      app.say(await work());
    } catch (error) {
      app.fail(`The desktop was not changed: ${error instanceof Error ? error.message : ""}`);
    }
    look();
  };
  const before = () => {
    const id = readEntry()?.links?.before ?? null;
    return id === null ? null : nameOf(id);
  };
  const reason = program === null ? "this runs from source" : isDesktop ? null : "no desktop here";
  const cannot = () =>
    app.fail(
      program === null
        ? "A program that runs from source has no place that lasts."
        : "This terminal has no desktop. Do it where you sit.",
    );
  const menuRow = (): PickRow => {
    const isThere = readEntry() !== null;
    return {
      ...formRow(
        "menu",
        "In the menu",
        isThere ? "yes" : "no",
        reason ?? "opens in a terminal of its own",
      ),
      enter: isThere ? "remove" : "add",
      keep: true,
      run: () => {
        if (program === null || !isDesktop) cannot();
        else
          void change(async () => {
            if (!isThere) {
              await writeEntry(program, null);
              return `“${NAME}” is in the menu.`;
            }
            const other = before();
            const hadLinks = readEntry()?.links != null;
            await removeEntry();
            return hadLinks && other !== null
              ? `It is out of the menu, and ${other} opens T3's links again.`
              : "It is out of the menu.";
          });
      },
    };
  };
  const askForLinks = (own: string, now: LinkProgram | null) =>
    app.open({
      kind: "choose",
      title: "Open t3code:// links in this program?",
      text:
        now === null
          ? "Nothing opens them now. Links to web pages stay with your browser."
          : `${now.name} opens them now. It gets them back when you turn this off or remove ${COMMAND}.`,
      answers: [
        {
          key: "y",
          label: "Open them here",
          run: () =>
            void change(async () => {
              if (!(await takeLinks(own)))
                throw new Error("it needs `xdg-mime`, which is part of xdg-utils.");
              return "T3's links open here now.";
            }),
        },
        { key: "n", label: "Leave it", run: () => {} },
      ],
    });
  const linksRow = (): PickRow => {
    const isOurs = links?.id === ENTRY;
    const other = isOurs ? before() : null;
    return {
      ...formRow(
        "links",
        "T3's links",
        links === undefined
          ? "Looking"
          : links === null
            ? "nothing opens them"
            : isOurs
              ? "open here"
              : links.name,
        isOurs
          ? other === null
            ? "t3code://"
            : `t3code://, before that in ${other}`
          : "t3code://",
      ),
      enter: isOurs ? "give them back" : "change",
      run: () => {
        if (program === null || !isDesktop) cannot();
        else if (isOurs)
          void change(async () => {
            await giveLinksBack(program);
            return other === null ? "They open here no longer." : `${other} opens them again.`;
          });
        else if (links !== undefined) askForLinks(program, links);
      },
      keep: isOurs,
    };
  };
  const copyRow = (
    key: string,
    name: string,
    value: string,
    words: string,
    note = `Enter copies \`${words}\``,
  ): PickRow => ({
    ...formRow(key, name, value, note),
    enter: "copy",
    run: () => app.copy(words, "Command"),
  });
  const commandRows = (): ReadonlyArray<PickRow> => {
    if (command === undefined)
      return [{ ...formRow("t3", "Command t3", "Looking"), run: () => {} }];
    if (command === null)
      return [
        copyRow("t3", "Command t3", "not on the PATH", INSTALL, "Enter copies what installs it"),
      ];
    if (command.version === null)
      return [
        copyRow(
          "t3",
          "Command t3",
          "does not start",
          INSTALL,
          `${short(command.path)}  Enter copies what repairs it`,
        ),
      ];
    return [
      copyRow("t3", "Command t3", command.version, command.path, short(command.path)),
      copyRow(
        "service",
        "As a service",
        command.service ?? "T3 does not say",
        /^not installed|^needs/u.test(command.service ?? "")
          ? "t3 service install"
          : "t3 service status",
      ),
    ];
  };
  app.open({
    kind: "form",
    title: "This computer",
    rows: () => [menuRow(), linksRow(), ...commandRows()],
  });
}

export const desktopActions: ReadonlyArray<Action> = [
  {
    id: "desktop.open",
    name: "This computer: menu, links and the command t3",
    terms: [
      "cli",
      "setup",
      "install",
      "repair",
      "desktop entry",
      "app menu",
      "launcher",
      "link handler",
      "default app",
      "tray",
      "background service",
      "shortcut",
    ],
    run: openThisComputer,
  },
];
