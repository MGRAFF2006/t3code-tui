/** Requests for a secret and for feedback, read from the thread. Pure. */
import {
  type FeedbackRequestItem,
  feedbackCardPreview,
  feedbackPreviewFields,
  feedbackTraceLines,
  feedbackTraceSummary,
} from "@t3tools/client-runtime/feedback-request";
import {
  type SecretRequestItem,
  secretRequestInputs,
  secretRequestLink,
  secretRequestPrivacyNote,
} from "@t3tools/client-runtime/secret-request";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { FeedbackRequest, SecretRequest } from "./types.ts";

type Shown = Pick<OrchestrationV2ThreadProjection, "visibleTurnItems">;

/** Only the thread that was asked can answer; a fork shows the same request without its own say. */
export const openSecrets = ({ visibleTurnItems }: Shown): ReadonlyArray<SecretRequestItem> =>
  visibleTurnItems.flatMap(({ item, visibility }) =>
    item.type === "secret_request" && item.secretStatus === "pending" && visibility === "local"
      ? [item]
      : [],
  );
export const openFeedback = ({ visibleTurnItems }: Shown): ReadonlyArray<FeedbackRequestItem> =>
  visibleTurnItems.flatMap(({ item, visibility }) =>
    item.type === "feedback_request" && item.feedbackStatus === "pending" && visibility === "local"
      ? [item]
      : [],
  );

const secret = (item: SecretRequestItem): SecretRequest => ({
  kind: "secret",
  id: RuntimeRequestId.make(item.id),
  createdAt: (item.startedAt ?? item.updatedAt).epochMilliseconds,
  label: item.label,
  reason: item.reason,
  url: secretRequestLink(item)?.href ?? null,
  note: secretRequestPrivacyNote(item),
  blocked: null,
  fields: secretRequestInputs(item).map(({ key, placeholder, optional, ...input }) => ({
    name: key,
    label: item.fields?.find(({ name }) => name === key)?.label ?? input.label,
    placeholder: placeholder === "" ? null : placeholder,
    secret: input.secret,
    optional,
  })),
});

function feedbackText(item: FeedbackRequestItem, conversation: boolean): string {
  const preview = feedbackCardPreview(item, conversation);
  const fields = feedbackPreviewFields(preview).map(({ label, value }) => `${label}: ${value}`);
  if (preview.trace === null) return fields.join("\n");
  const lines = feedbackTraceLines(preview.trace).map(({ line, text }) =>
    text === undefined ? line : `${line}\n${text}`,
  );
  return [fields.join("\n"), [feedbackTraceSummary(preview.trace), ...lines].join("\n")].join(
    "\n\n",
  );
}

const feedback = (item: FeedbackRequestItem): FeedbackRequest => ({
  kind: "feedback",
  id: RuntimeRequestId.make(item.id),
  createdAt: (item.startedAt ?? item.updatedAt).epochMilliseconds,
  title: item.preview.subject,
  text: feedbackText(item, false),
  conversation: item.conversationTrace === undefined ? null : feedbackText(item, true),
  blocked: null,
});

export const askedFor = (thread: Shown): ReadonlyArray<SecretRequest | FeedbackRequest> => [
  ...openSecrets(thread).map(secret),
  ...openFeedback(thread).map(feedback),
];
