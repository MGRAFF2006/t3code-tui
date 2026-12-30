import { feedbackRequestFailureMessage } from "@t3tools/client-runtime/feedback-request";
import {
  secretRequestAnswerInput,
  secretRequestFailureMessage,
  type SecretRequestReply,
} from "@t3tools/client-runtime/secret-request";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { Asker } from "../../ask.ts";
import { done, failure, notConnected } from "../../errors.ts";
import type { Result, ThreadRef } from "../../types.ts";
import type { AskActions } from "./types.ts";
import { secretActions } from "../secrets/live.ts";
import type { SecretActions } from "../secrets/types.ts";
import { openFeedback, openSecrets } from "./view.ts";

const QUIET = { reportFailure: false, reportDefect: false } as const;
const ANSWERED = "This is already answered.";

export function askActions(
  services: Asker,
  ref: ThreadRef,
  projection: () => OrchestrationV2ThreadProjection | null,
): AskActions & SecretActions {
  const { atoms, registry, hostLabel } = services;
  const { environmentId } = ref;
  const connected = () =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";
  const said = (
    result: AtomCommandResult<unknown, unknown>,
    explain: (error: unknown) => string,
  ): Result =>
    result._tag === "Success"
      ? done
      : failure(
          isAtomCommandInterrupted(result)
            ? notConnected(hostLabel(environmentId))
            : explain(squashAtomCommandFailure(result)),
        );
  const secret = async (id: string, reply: SecretRequestReply): Promise<Result> => {
    const data = projection();
    const item = data && openSecrets(data).find((candidate) => candidate.id === id);
    if (!item) return failure(ANSWERED);
    if (!connected()) return failure(notConnected(hostLabel(environmentId)));
    const input = secretRequestAnswerInput(item, reply);
    if (input === null) return failure("Fill in every field first.");
    // Any other error could repeat what was typed, so only T3's own words for this get through.
    return said(
      await runAtomCommand(
        registry,
        atoms.server.answerSecretRequest,
        { environmentId, input },
        QUIET,
      ),
      secretRequestFailureMessage,
    );
  };
  return {
    answerSecret: (id, values) => secret(id, { type: "save", values }),
    declineSecret: (id) => secret(id, { type: "decline" }),
    ...secretActions(services, ref, (id, source, reference) =>
      secret(id, { type: "reference", source, reference }),
    ),
    answerFeedback: async (id, answer) => {
      const data = projection();
      const item = data && openFeedback(data).find((candidate) => candidate.id === id);
      if (!item) return failure(ANSWERED);
      if (!connected()) return failure(notConnected(hostLabel(environmentId)));
      const conversation = answer === "send with conversation";
      if (conversation && item.conversationTrace === undefined)
        return failure("The conversation cannot be sent with this report.");
      return said(
        await runAtomCommand(
          registry,
          atoms.server.answerFeedbackRequest,
          {
            environmentId,
            input: {
              threadId: item.threadId,
              turnItemId: item.id,
              answer: answer === "decline" ? "decline" : "send",
              ...(conversation ? { includeConversation: true } : {}),
            },
          },
          QUIET,
        ),
        feedbackRequestFailureMessage,
      );
    },
  };
}
