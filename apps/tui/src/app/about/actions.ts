/** What runs here and on the machines, for a report, and whose work is in it. */
import { licenses, version } from "../../about.ts";
import { bold, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Line } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { row } from "../conversation/rows.ts";
import type { Action, App } from "../types.ts";

const PROJECT = "https://github.com/MGRAFF2006/t3code-tui";
const NAMES = 24;

function openLicences(app: App): void {
  // A text of some thousand lines is only laid out again for another width.
  let laid: { readonly width: number; readonly lines: ReadonlyArray<Line> } | null = null;
  app.open({
    kind: "text",
    title: "Licences",
    status: "",
    foot: () => "`t3-tui --licenses` prints them.",
    keys: [{ key: "c", label: "copy", run: () => app.copy(licenses, "Licences") }],
    lines: (width) => {
      laid =
        laid?.width === width
          ? laid
          : { width, lines: licenses.split("\n").flatMap((line) => paragraph(line, width)) };
      return laid.lines;
    },
  });
}

function openAbout(app: App): void {
  const machines = app.client.machines();
  const stop = machines.subscribe(() => app.redraw("data"));
  const facts = (): ReadonlyArray<readonly [name: string, value: string]> => [
    ["This client", version],
    ...machines
      .get()
      .machines.map(
        (machine) =>
          [
            machine.label,
            [machine.version ?? "not known", machine.system, machine.on ? null : "not used"]
              .filter((each) => each !== null)
              .join(", "),
          ] as const,
      ),
  ];
  app.open({
    kind: "text",
    title: "About",
    status: "",
    foot: () => "",
    closed: () => {
      stop();
      machines.close();
    },
    keys: [
      { key: "l", label: "licences", run: () => openLicences(app) },
      {
        key: "c",
        label: "copy for a report",
        run: () =>
          app.copy(
            facts()
              .map(([name, value], index) => `${index === 0 ? name : `Machine ${index}`}: ${value}`)
              .join("\n"),
            "Versions",
          ),
      },
      { key: "b", label: "its page", run: () => browse(app, PROJECT) },
    ],
    lines: (width) => [
      ...paragraph([bold("T3 Code in the terminal")], width),
      ...paragraph(
        "Not made by the T3 Code team. It works with the T3 Code of your machines.",
        width,
        {
          style: QUIET,
        },
      ),
      row(null, []),
      ...facts().map(([name, value]) =>
        row(null, [quiet(name.slice(0, NAMES - 2).padEnd(NAMES)), { text: value }]),
      ),
    ],
  });
}

export const aboutActions: ReadonlyArray<Action> = [
  {
    id: "about.open",
    name: "About",
    terms: ["version", "support", "help", "report"],
    run: openAbout,
  },
  {
    id: "about.licences",
    name: "Licences",
    terms: ["licenses", "open source", "third party"],
    run: openLicences,
  },
];
