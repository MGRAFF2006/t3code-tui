import { toolCallLines, turnItemOutputText } from "@t3tools/client-runtime/work-log/item-detail";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

type ItemOf<T extends OrchestrationV2TurnItem["type"]> = Extract<
  OrchestrationV2TurnItem,
  { readonly type: T }
>;
type Part = string | null | undefined;

const CONTEXT = 3;

const titled = (title: string, text: Part): Part => (text?.trim() ? `${title}\n${text}` : null);

/** A patch from the two texts of an edit. Tools hand over an excerpt, so its line numbers count from there. */
function patchOf(path: string, before: string, after: string): string {
  const lines = (text: string) => (text === "" ? [] : text.replace(/\n$/u, "").split("\n"));
  const old = lines(before);
  const next = lines(after);
  let start = 0;
  while (start < Math.min(old.length, next.length) && old[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < Math.min(old.length, next.length) - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end += 1;
  const from = Math.max(0, start - CONTEXT);
  const tail = Math.min(end, CONTEXT);
  const range = (count: number) => `${count === 0 ? 0 : from + 1},${count}`;
  return [
    `--- ${before === "" ? "/dev/null" : `a/${path}`}`,
    `+++ ${after === "" ? "/dev/null" : `b/${path}`}`,
    `@@ -${range(old.length - from - end + tail)} +${range(next.length - from - end + tail)} @@`,
    ...old.slice(from, start).map((line) => ` ${line}`),
    ...old.slice(start, old.length - end).map((line) => `-${line}`),
    ...next.slice(start, next.length - end).map((line) => `+${line}`),
    ...old.slice(old.length - end, old.length - end + tail).map((line) => ` ${line}`),
  ].join("\n");
}

/** Providers record a patch, bare hunks or just the text of a new or deleted file. The web app keeps this rule to itself. */
function editText(item: ItemOf<"file_change">): string {
  const { fileName, status, diffStr, oldStr, newStr, changes = [] } = item;
  const [change] = changes;
  if (diffStr?.trim()) {
    // A failed edit holds what the provider said, not a patch.
    if (status === "failed" || /^(?:diff --git |--- |Index: )/u.test(diffStr)) return diffStr;
    if (/^\s*@@ /u.test(diffStr))
      return `--- a/${change?.oldPath ?? fileName}\n+++ b/${change?.path ?? fileName}\n${diffStr.trimStart()}`;
    if (change?.operation === "add") return patchOf(fileName, "", diffStr);
    if (change?.operation === "delete") return patchOf(fileName, diffStr, "");
    return diffStr;
  }
  if (oldStr !== undefined || newStr !== undefined)
    return patchOf(fileName, oldStr ?? "", newStr ?? "");
  return changes.length === 0
    ? fileName
    : changes
        .map(({ operation, path, oldPath }) =>
          oldPath ? `${operation} ${oldPath} → ${path}` : `${operation} ${path}`,
        )
        .join("\n");
}

/** null when the item only names its files. */
export const patchText = (item: OrchestrationV2TurnItem): string | null =>
  item.type === "file_change" &&
  (item.diffStr?.trim() || item.oldStr !== undefined || item.newStr !== undefined)
    ? editText(item)
    : null;

const questionsText = (item: ItemOf<"user_input_request">) =>
  item.questions
    .map(({ question, options }) =>
      [
        question,
        ...options.map(({ label, description }) =>
          description === label ? `- ${label}` : `- ${label}: ${description}`,
        ),
      ].join("\n"),
    )
    .join("\n\n");

/** `name: value`, and long values below their name. */
function argumentsText(input: unknown): Part {
  const { args, argsText } = toolCallLines({ args: input });
  return (
    args
      ?.map(({ key, text }) => (text.includes("\n") ? `${key}:\n${text}` : `${key}: ${text}`))
      .join("\n") ?? argsText
  );
}

/** Everything an activity shows when opened: what was asked, then what came back. */
export function detailText(activity: ThreadFeedActivity, item: OrchestrationV2TurnItem): string {
  const output = turnItemOutputText(item);
  const parts = ((): ReadonlyArray<Part> => {
    switch (item.type) {
      case "command_execution":
        return [`$ ${item.input}`, output, item.exitCode ? `Exit code ${item.exitCode}` : null];
      case "reasoning":
        return [item.text];
      case "file_change":
        return [editText(item)];
      case "dynamic_tool":
        return [argumentsText(item.input), output];
      case "subagent":
        return [
          titled("Task", item.prompt),
          item.result?.trim() ? titled("Result", item.result) : titled("So far", item.progress),
        ];
      case "user_input_request":
        // With answers T3 has its own text for it, without them it would be JSON.
        return [item.questionAnswer ? activity.getFullDetail() : questionsText(item)];
      case "approval_request":
        return [item.prompt, item.reason];
      case "file_search":
        return [item.pattern, output];
      case "web_search":
        return [item.patterns?.join("\n"), output];
      default:
        return [output ?? activity.detail];
    }
  })();
  return parts.filter((part) => typeof part === "string" && part.trim() !== "").join("\n\n");
}
