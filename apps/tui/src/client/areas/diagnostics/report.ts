/** The diagnostics as text that may stand in a public bug report. Pure. */
// oxlint-disable effecttsgo/global-date -- plain text from plain numbers
import { plainly, withoutSecrets } from "../../secrets.ts";
import type { DiagnosticsState } from "./types.ts";

const safe = (text: string) => plainly(withoutSecrets(text));
const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
const time = (at: number) => new Date(at).toISOString().slice(0, 19).replace("T", " ");

export function reportOf(
  { readAt, load, unmeasured, failures, warnings, slowest, processes }: DiagnosticsState,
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
    ...[unmeasured.load, unmeasured.processes]
      .filter((why) => why !== null)
      .map((why) => `Not measured: ${safe(why)}`),
    ...part(
      "Failures",
      failures.map(
        ({ name, cause, count, lastAt }) =>
          `${count}× ${name}: ${safe(cause)} (last ${time(lastAt)})`,
      ),
    ),
    ...part(
      "Warnings",
      warnings.map(
        ({ level, message, at, count }) =>
          `${count}× ${level}: ${safe(message)} (last ${time(at)})`,
      ),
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
