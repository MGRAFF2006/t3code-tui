// oxlint-disable effecttsgo/node-builtin-import -- a small program that turns files into a page
/**
 * Writes docs/terminals.md from what `compat --json` found: `compat-table FOLDER > docs/terminals.md`. The keys come from
 * the parser's recordings.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { InputParser } from "./parser.ts";
import type { Capabilities } from "./types.ts";

interface Report {
  readonly capabilities: Capabilities;
  readonly answers: {
    readonly modes: Readonly<Record<string, number>>;
    readonly keyboard: number | null;
    readonly version: string | null;
    readonly notifications: boolean;
    readonly tmux: { readonly outside: string } | null;
  };
}

const HIDDEN = "–";
const fixtures = new URL("fixtures/", import.meta.url);

/** The key that a press really became, from the recording of the same name. */
function pressed(name: string, action: string): string | null {
  const { pressed } = JSON.parse(
    NodeFS.readFileSync(new URL(`${encodeURIComponent(name)}.json`, fixtures), "utf8"),
  ) as { readonly pressed: ReadonlyArray<readonly [string, string]> };
  const bytes = pressed.find(([label]) => label === action)?.[1];
  if (bytes === undefined) return null;
  let key = "";
  new InputParser((token) => {
    if (token.type === "key")
      key += `${token.ctrl ? "ctrl+" : ""}${token.shift ? "shift+" : ""}${token.key}`;
  }).feed(Buffer.from(bytes, "latin1"));
  return key;
}

const FORMS = { true: "exact", "256": "256", "16": "16", none: "none" } as const;

function lightAndDark({ capabilities, answers }: Report): string {
  if ((answers.modes["2031"] ?? 0) > 0) return "at once";
  return capabilities.background === null ? "dark assumed" : "on focus";
}

function clipboard({ capabilities, answers }: Report): string {
  if (answers.tmux !== null) return "tmux";
  if (capabilities.clipboardWrite === "no") return HIDDEN;
  return capabilities.clipboardWrite === "yes" ? "OSC 52" : "OSC 52, unconfirmed";
}

function notifications({ capabilities, answers }: Report): string {
  if (!capabilities.notifications) return HIDDEN;
  const name = answers.tmux?.outside || (answers.version ?? "");
  return /^(?:ghostty|WezTerm)/i.test(name) ? "OSC 777" : /^iTerm2/.test(name) ? "OSC 9" : "OSC 99";
}

const COLUMNS: ReadonlyArray<readonly [string, (report: Report, name: string) => string]> = [
  [
    "Shift+Enter",
    (_, name) => (pressed(name, "shift+Return") === "shift+enter" ? "yes" : "is Enter, use ^J"),
  ],
  [
    "Ctrl+Enter",
    (_, name) => {
      const key = pressed(name, "ctrl+Return");
      return key === null ? "taken by it" : key === "ctrl+enter" ? "yes" : "is Enter, use ^S";
    },
  ],
  ["Esc", ({ answers }) => ((answers.keyboard ?? 0) & 1 ? "at once" : "after 40 ms")],
  ["Colours", ({ capabilities }) => FORMS[capabilities.colors]],
  ["Palette", ({ capabilities }) => (capabilities.palette === null ? "ours" : "read")],
  ["Light and dark", lightAndDark],
  ["Whole frames", ({ capabilities }) => (capabilities.synchronizedOutput ? "yes" : "not said")],
  ["Curly line", ({ capabilities }) => (capabilities.styledUnderline ? "yes" : "straight")],
  ["Links", ({ capabilities }) => (capabilities.links ? "yes" : HIDDEN)],
  ["Emoji groups", ({ capabilities }) => (capabilities.graphemeWidths ? "whole" : "do not send")],
  ["Copy over SSH", clipboard],
  ["Notification", notifications],
  ["Progress", ({ capabilities }) => (capabilities.progress ? "yes" : HIDDEN)],
  ["Images", ({ capabilities }) => capabilities.images ?? HIDDEN],
];

const folder = process.argv[2] ?? ".";
const rows = NodeFS.readdirSync(folder)
  .filter((file) => file.endsWith(".json"))
  .map((file) => {
    const name = file.replace(".json", "");
    const report: Report = JSON.parse(NodeFS.readFileSync(NodePath.join(folder, file), "utf8"));
    return [name.replaceAll("+", " + "), ...COLUMNS.map(([, form]) => form(report, name))];
  })
  .toSorted(
    ([one = ""], [other = ""]) =>
      Number(one.includes("tmux")) - Number(other.includes("tmux")) || one.localeCompare(other),
  );

const line = (cells: ReadonlyArray<string>) => `| ${cells.join(" | ")} |`;
process.stdout.write(
  `${[
    line(["Terminal", ...COLUMNS.map(([title]) => title)]),
    line(["Terminal", ...COLUMNS].map(() => "---")),
    ...rows.map(line),
  ].join("\n")}\n`,
);
