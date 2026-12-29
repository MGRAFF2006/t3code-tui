/** Sends the copies of attached files to a server when their message goes out. */
// oxlint-disable effecttsgo/global-fetch -- the upload address is signed; the shared client would add its own headers
import { EnvironmentRegistry, EnvironmentSupervisor } from "@t3tools/client-runtime/connection";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { shouldRetryThreadOutboxDelivery } from "@t3tools/client-runtime/state/thread-outbox";
import {
  createAttachmentEnvironmentAtoms,
  deletePendingAttachmentUpload,
  runAttachmentUploadCycle,
} from "@t3tools/client-runtime/state/attachments";
import { AttachmentCreateUploadUrlInput } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type ChatAttachment,
  ChatAttachmentId,
  getProviderAttachmentLimitError,
} from "@t3tools/contracts/chatAttachment";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import type { AttachmentFiles } from "./attachments.ts";
import { errorSentence } from "./errors.ts";
import type { StoredAttachment } from "./outbox.ts";

const isUploadInput = Schema.is(AttachmentCreateUploadUrlInput);
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

class UploadFailed extends Schema.TaggedError<UploadFailed>()("UploadFailed", {
  file: Schema.String,
  /** The server answered no, as opposed to a lost connection. */
  refused: Schema.Boolean,
}) {
  override get message(): string {
    return `The server did not take ${this.file}. Remove it or try again.`;
  }
}

const isUploadFailed = Schema.is(UploadFailed);

async function post(url: string, file: StoredAttachment, bytes: Uint8Array, signal: AbortSignal) {
  const response = await globalThis.fetch(url, {
    method: "POST",
    body: bytes as Uint8Array<ArrayBuffer>,
    headers: { "content-type": file.mimeType },
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(UPLOAD_TIMEOUT_MS)]),
  });
  if (!response.ok) throw new UploadFailed({ file: file.name, refused: true });
}

export interface Uploads {
  /** `later` when the connection is the reason, so the message stays in the outbox. */
  readonly upload: (
    environmentId: EnvironmentId,
    attachments: ReadonlyArray<StoredAttachment>,
  ) => Promise<ReadonlyArray<ChatAttachment> | "later" | { readonly refused: string }>;
  readonly drop: AttachmentFiles["drop"];
}

export function createUploads(
  atoms: Pick<Atoms, "runtime" | "run">,
  registry: AtomRegistry.AtomRegistry,
  files: AttachmentFiles,
): Uploads {
  const commands = createAttachmentEnvironmentAtoms(atoms.runtime);
  /** A second attempt at the same message uses what the first one uploaded. */
  const uploaded = new Map<string, ChatAttachment>();

  const baseUrl = (environmentId: EnvironmentId) =>
    atoms.run(
      registry,
      EnvironmentRegistry.EnvironmentRegistry.pipe(
        Effect.flatMap((environments) =>
          environments.run(
            environmentId,
            EnvironmentSupervisor.EnvironmentSupervisor.pipe(
              Effect.flatMap((supervisor) => SubscriptionRef.get(supervisor.prepared)),
            ),
          ),
        ),
        Effect.map(Option.map((prepared) => prepared.httpBaseUrl)),
        Effect.map(Option.getOrNull),
      ),
    );

  const one = async (environmentId: EnvironmentId, file: StoredAttachment) => {
    const key = `${environmentId}:${file.id}`;
    const known = uploaded.get(key);
    if (known) return known;
    const { type, name, mimeType, sizeBytes } = file;
    const upload = { type, name, mimeType, sizeBytes };
    if (!isUploadInput(upload)) return { refused: `${name} cannot be sent. Remove it.` };
    const bytes = await files.read(file).catch(() => null);
    if (bytes === null) return { refused: `The copy of ${name} is gone. Attach it again.` };
    const base = await baseUrl(environmentId).catch(() => null);
    if (base === null) return "later" as const;
    const result = await Effect.runPromise(
      runAttachmentUploadCycle({
        registry,
        createUploadUrl: commands.createUploadUrl,
        remove: commands.remove,
        environmentId,
        upload,
        resolveUploadUrl: (relativeUrl) => resolveAssetUrl(base, relativeUrl),
        transport: (url) =>
          Effect.tryPromise({
            try: (signal) => post(url, file, bytes, signal),
            catch: (cause) =>
              isUploadFailed(cause) ? cause : new UploadFailed({ file: name, refused: false }),
          }),
      }),
    );
    if (result.status === "uploaded") {
      const attachment: ChatAttachment = {
        type,
        id: ChatAttachmentId.make(result.attachmentId),
        name,
        mimeType,
        sizeBytes,
      };
      uploaded.set(key, attachment);
      return attachment;
    }
    if (result.attachmentId)
      deletePendingAttachmentUpload({
        registry,
        remove: commands.remove,
        environmentId,
        attachmentId: result.attachmentId,
      });
    if (result.step === "mint" && !shouldRetryThreadOutboxDelivery(result.error))
      return { refused: errorSentence(result.error, "The server", `${name} was refused.`) };
    return isUploadFailed(result.error) && result.error.refused
      ? { refused: result.error.message }
      : ("later" as const);
  };

  return {
    drop: files.drop,
    upload: async (environmentId, attachments) => {
      const problem = getProviderAttachmentLimitError(attachments);
      if (problem) return { refused: problem };
      const sent: Array<ChatAttachment> = [];
      for (const file of attachments) {
        const result = await one(environmentId, file);
        if (result === "later" || "refused" in result) return result;
        sent.push(result);
      }
      return sent;
    },
  };
}
