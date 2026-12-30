/**
 * Which requests start a webhook task, as a person writes it: `body.action in opened, reopened`. One line is one filter.
 * The rules are those of T3 (`contracts/scheduledTask.ts`), which checks them again; a test compares the two.
 */
import type { ScheduledTaskWebhookFilter } from "@t3tools/contracts/scheduledTask";

export type Filter = ScheduledTaskWebhookFilter;
export const MOST_FILTERS = 16;

const SIGNS = {
  equals: "=",
  notEquals: "!=",
  startsWith: "starts with",
} as const;
const PATH = /^(?:body|headers|query)(?:\.\s*[^.\s][^.]*)*$/u;
const LINE = /^(.+?)\s+(?:(=|!=|starts with|in)(?:\s+(.*))?|(exists))$/iu;

export const FILTER_HELP =
  "A part of the request and what it has to be: body.action = opened, headers.x-event != ping, body.ref starts with refs/heads/, body.action in opened, reopened, or body.pull_request exists.";

export const filterWords = (filter: Filter): string => {
  if (filter.op === "exists") return `${filter.path} exists`;
  if (filter.op === "in") return `${filter.path} in ${filter.value.join(", ")}`;
  return `${filter.path} ${SIGNS[filter.op]} ${filter.value}`;
};

export function readFilter(
  text: string,
): { readonly ok: true; readonly filter: Filter } | { readonly ok: false; readonly why: string } {
  const [, path = "", sign, value = "", exists] = LINE.exec(text.trim()) ?? [];
  const no = (why: string) => ({ ok: false as const, why });
  if (sign === undefined && exists === undefined)
    return no("Write a part of the request, then =, !=, starts with, in or exists.");
  if (!PATH.test(path))
    return no("The part begins with body, headers or query, such as body.action.");
  if (sign === undefined) return { ok: true, filter: { path, op: "exists" } };
  if (sign.toLowerCase() === "in") {
    const values = value
      .split(",")
      .map((each) => each.trim())
      .filter((each) => each !== "");
    return values.length === 0
      ? no("Write at least one word behind in.")
      : { ok: true, filter: { path, op: "in", value: values } };
  }
  if (value === "")
    return no(`Write what it is compared with. ${path} exists asks only whether it is there.`);
  const op = sign === "=" ? "equals" : sign === "!=" ? "notEquals" : "startsWith";
  return { ok: true, filter: { path, op, value } };
}

const PART = /\{\{([^{}]*)\}\}/gu;
const KNOWN = /^(?:(?:body|headers|query)(?:\.\s*[^.\s][^.]*)*|request)$/u;

/** Why this cannot name a request, or null. */
export function problemWithKey(key: string): string | null {
  const parts = [...key.matchAll(PART)];
  const rest = key.replace(PART, "");
  return parts.length > 0 &&
    parts.every(([, part]) => KNOWN.test(part!.trim())) &&
    !rest.includes("{{") &&
    !rest.includes("}}")
    ? null
    : "It needs a part of the request in braces, such as {{headers.x-github-delivery}} or {{body.id}}.";
}
