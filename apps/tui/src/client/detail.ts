import { turnItemOutputText } from "@t3tools/client-runtime/work-log/item-detail";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

/** Everything an activity shows when opened: what was asked, then what came back. */
export function detailText(activity: ThreadFeedActivity, item: OrchestrationV2TurnItem): string {
  const output = turnItemOutputText(item);
  const parts = (() => {
    switch (item.type) {
      case "command_execution":
        return [`$ ${item.input}`, output, item.exitCode ? `Exit code ${item.exitCode}` : null];
      case "reasoning":
        return [item.text];
      case "file_change":
        return [item.diffStr ?? activity.getFullDetail()];
      case "dynamic_tool":
        return [JSON.stringify(item.input, null, 2), output];
      default:
        return [output ?? activity.getFullDetail() ?? activity.detail];
    }
  })();
  return parts.filter((part) => typeof part === "string" && part !== "").join("\n\n");
}
