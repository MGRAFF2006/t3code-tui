/** The diagnostics as text that may stand in a public bug report. Pure. */
// oxlint-disable effecttsgo/global-date -- plain text from plain numbers
import type { DiagnosticsState } from "./types.ts";

const HOME = /(?:\/home|\/Users|[A-Za-z]:\\Users)[\\/][^\\/\s"'`:]+/gu;
/** Keys, tokens and passwords, by their name, their usual prefixes, or because they stand in an address. */
const SECRETS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(\w+:\/\/)[^\s/@]+@/gu, "$1…@"],
  [
    /\b((?:[\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|credential)[\w-]*)["']?\s*[=:]\s*["']?)(?:bearer\s+)?[^\s"'&,;]+/giu,
    "$1…",
  ],
  [/\bbearer\s+[\w.~+/-]+=*/giu, "Bearer …"],
  [/\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|glpat|xox[abprs]|npm|AKIA)[-_]?[\w-]{12,}/gu, "…"],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/gu, "…"],
  [/[?&#][^\s"'`]*/gu, ""],
];

export const withoutSecrets = (text: string): string =>
  SECRETS.reduce((left, [pattern, by]) => left.replace(pattern, by), text.replace(HOME, "~"));

const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
const time = (at: number) => new Date(at).toISOString().slice(0, 19).replace("T", " ");

export function reportOf(
  { readAt, load, failures, warnings, slowest, processes }: DiagnosticsState,
  machine: { readonly version: string | null; readonly system: string | null },
): string {
  const part = (title: string, lines: ReadonlyArray<string>) =>
    lines.length === 0 ? [] : ["", title, ...lines];
  return [
    `T3 Code ${machine.version ?? "of unknown version"}${machine.system ? `, ${machine.system}` : ""}`,
    ...(readAt === null ? [] : [`Read ${time(readAt)} UTC`]),
    ...(load === null
      ? []
      : [
          `Load: ${load.cpu === null ? "" : `${Math.round(load.cpu * 100)} % of `}${load.cpus} CPUs, ${gigabytes(load.memoryUsed)} of ${gigabytes(load.memoryTotal)} GB memory`,
        ]),
    ...part(
      "Failures",
      failures.map(
        ({ name, cause, count, lastAt }) =>
          `${count}× ${name}: ${withoutSecrets(cause)} (last ${time(lastAt)})`,
      ),
    ),
    ...part(
      "Warnings",
      warnings.map(({ level, message, at }) => `${time(at)} ${level}: ${withoutSecrets(message)}`),
    ),
    ...part(
      "Slowest",
      slowest.map(({ name, ms, at }) => `${ms} ms ${name} (${time(at)})`),
    ),
    ...part(
      "Processes",
      processes.map(
        ({ name, depth, cpu, memory }) =>
          `${"  ".repeat(depth)}${name}: ${Math.round(cpu * 100)} % CPU, ${Math.round(memory / 1024 ** 2)} MB`,
      ),
    ),
  ].join("\n");
}
