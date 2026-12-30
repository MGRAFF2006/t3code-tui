/** Checks in words: what failed stands alone, what passed goes together. */
import { inked, quiet } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import type { Check } from "../../client/areas/pulls/types.ts";
import { count } from "../format.ts";

const LOUD: ReadonlySet<Check["status"]> = new Set([
  "failure",
  "action-required",
  "pending",
  "cancelled",
]);
const ORDER = ["failure", "action-required", "cancelled", "pending"];

export const checkSymbol = ({ status }: Check): Span => {
  if (status === "failure") return icon("failed");
  if (status === "action-required") return icon("approval");
  if (status === "pending") return icon("working");
  return status === "success" ? icon("done") : icon("waiting");
};
const NOTES: Partial<Record<Check["status"], string>> = {
  "action-required": "waits for somebody",
  cancelled: "cancelled",
  skipped: "skipped",
};
export const checkNote = ({ status, description, required }: Check): string =>
  [description ?? NOTES[status] ?? "", required && LOUD.has(status) ? "required" : ""]
    .filter(Boolean)
    .join(", ");

/** Those that need a look, worst first, and those that are fine. */
export function sortChecks(checks: ReadonlyArray<Check>) {
  return {
    loud: checks
      .filter(({ status }) => LOUD.has(status))
      .toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)),
    fine: checks.filter(({ status }) => !LOUD.has(status)),
  };
}

export function checksSummary(checks: ReadonlyArray<Check>): ReadonlyArray<Span> {
  const number = (status: Check["status"]) =>
    checks.filter((check) => check.status === status).length;
  const [failed, asking, running, cancelled] = [
    number("failure"),
    number("action-required"),
    number("pending"),
    number("cancelled"),
  ];
  const rest = [
    asking > 0 ? inked(`${asking} waiting for somebody`, "needs") : null,
    failed > 0 ? inked(`${failed} failed`, "failed") : null,
    cancelled > 0 ? quiet(`${cancelled} cancelled`) : null,
    running > 0 ? inked(`${running} running`, "working") : null,
  ].filter((span) => span !== null);
  return [
    quiet(count(checks.length, "check")),
    ...(rest.length === 0 ? [quiet(", all passed")] : rest.flatMap((span) => [quiet(", "), span])),
  ];
}

/** `check, test, build and 2 more` */
export function namesOf(names: ReadonlyArray<string>, room: number): string {
  let text = names.join(", ");
  for (let shown = names.length - 1; text.length > room && shown > 0; shown -= 1)
    text = `${names.slice(0, shown).join(", ")} and ${names.length - shown} more`;
  return text;
}
