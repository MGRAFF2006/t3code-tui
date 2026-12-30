/** What runs here and on the machines, for a report, and whose work is in it. */
import { licenses, version } from "../../about.ts";
import { bold, padded, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { measure } from "../../ui/text/cells.ts";
import type { Line } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { row } from "../conversation/rows.ts";
import type { Action, App } from "../types.ts";
import { COMMAND, NAME, REPOSITORY, UNOFFICIAL } from "../../name.ts";

const PROJECT = `https://github.com/${REPOSITORY}`;

const FULL_LINE = 55;
const OWN_LINE = /^(?:\s|[-*•=#]|\(?[0-9a-z]{1,3}[.)]\s|https?:)/iu;
/** Licences come with line ends of their own. Lines that only end because they were full are one paragraph again. */
export function reflowed(text: string): ReadonlyArray<string> {
  const lines: Array<string> = [];
  let isFull = false;
  for (const line of text.split("\n")) {
    const last = lines.at(-1);
    if (isFull && last !== undefined && line.trim() !== "" && !OWN_LINE.test(line))
      lines[lines.length - 1] = `${last} ${line.trim()}`;
    else lines.push(line.trimEnd());
    isFull = line.trimEnd().length >= FULL_LINE && !/^[-=_*\s]+$/u.test(line);
  }
  return lines;
}

function openLicences(app: App): void {
  // A text of some thousand lines is only laid out again for another width.
  let laid: { readonly width: number; readonly lines: ReadonlyArray<Line> } | null = null;
  app.open({
    kind: "text",
    title: "Licences",
    status: "",
    foot: () => `\`${COMMAND} --licenses\` prints them.`,
    keys: [{ key: "c", label: "copy", run: () => app.copy(licenses, "Licences") }],
    lines: (width) => {
      laid =
        laid?.width === width
          ? laid
          : {
              width,
              lines: reflowed(licenses).flatMap((line) =>
                paragraph(
                  /^-{20,}$/u.test(line) ? "─".repeat(Math.max(1, width - 4)) : line,
                  width,
                ),
              ),
            };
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
    foot: () => "It is a fork of T3 Code.",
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
    lines: (width) => {
      const all = facts();
      const names = Math.max(...all.map(([name]) => measure(name))) + 2;
      return [
        ...paragraph([bold(NAME)], width),
        ...paragraph("Your T3 Code threads in the terminal.", width, { style: QUIET }),
        row(null, []),
        ...paragraph(UNOFFICIAL, width),
        row(null, []),
        ...all.map(([name, value]) => row(null, [quiet(padded(name, names)), { text: value }])),
      ];
    },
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
