/**
 * Brings the copies of attached files to a server: as soon as a draft has them, and at the latest when their message goes
 * out. A message joins an upload that is on its way.
 */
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
import { sendFile } from "./areas/attachments/send-file.ts";
import type { Upload, UploadStates } from "./areas/attachments/types.ts";
import type { AttachmentFiles } from "./attachments.ts";
import { errorSentence } from "./errors.ts";
import type { StoredAttachment } from "./outbox.ts";
import { createSignal } from "./signal.ts";
import type { Signal } from "./types.ts";
import type { WantedFile } from "./worker/protocol.ts";

const isUploadInput = Schema.is(AttachmentCreateUploadUrlInput);
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
/** T3 throws a file away that no message took within a day. */
const KEPT_MS = 12 * 60 * 60_000;
const PROGRESS_MS = 100;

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

type Uploaded = ChatAttachment | "later" | { readonly refused: string };

export interface Uploads {
  /** `later` when the connection is the reason, so the message stays in the outbox. */
  readonly upload: (
    environmentId: EnvironmentId,
    attachments: ReadonlyArray<StoredAttachment>,
  ) => Promise<ReadonlyArray<ChatAttachment> | "later" | { readonly refused: string }>;
  /** The message has them now, so nobody needs the copies here any more. */
  readonly drop: AttachmentFiles["drop"];
  /** Everything drafts hold right now. What is new goes up, and what is gone is removed there too. */
  readonly want: (wanted: ReadonlyArray<WantedFile>) => void;
  readonly retry: (id: string) => void;
  readonly states: Signal<{ readonly files: UploadStates }>;
  readonly close: () => void;
}

export function createUploads(input: {
  readonly atoms: Pick<Atoms, "runtime" | "run" | "presentations">;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly files: AttachmentFiles;
  /** Files of messages that are not through yet. */
  readonly sending: () => ReadonlySet<string>;
}): Uploads {
  const { atoms, registry, files } = input;
  const commands = createAttachmentEnvironmentAtoms(atoms.runtime);
  const uploaded = new Map<string, { readonly attachment: ChatAttachment; readonly at: number }>();
  const running = new Map<string, Promise<Uploaded>>();
  const states = createSignal<{ readonly files: UploadStates }>({ files: {} });
  let wanted = new Map<string, WantedFile>();
  const machines = new Map<EnvironmentId, () => void>();

  const keyOf = (environmentId: EnvironmentId, file: Pick<StoredAttachment, "id">) =>
    `${environmentId}:${file.id}`;
  const connected = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";
  /** A file can have moved to another machine since, whose upload is what counts then. */
  const isWanted = (environmentId: string, id: string) =>
    wanted.get(id)?.environmentId === environmentId;
  const show = (environmentId: EnvironmentId, id: string, upload: Upload) => {
    if (isWanted(environmentId, id)) states.set({ files: { ...states.get().files, [id]: upload } });
  };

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
  const remove = (environmentId: EnvironmentId, attachmentId: string) =>
    deletePendingAttachmentUpload({
      registry,
      remove: commands.remove,
      environmentId,
      attachmentId,
    });

  const send = async (environmentId: EnvironmentId, file: StoredAttachment): Promise<Uploaded> => {
    const { id, type, name, mimeType, sizeBytes } = file;
    const upload = { type, name, mimeType, sizeBytes };
    if (!isUploadInput(upload)) return { refused: `${name} cannot be sent. Remove it.` };
    const bytes = await files.read(file).catch(() => null);
    if (bytes === null) return { refused: `The copy of ${name} is gone. Attach it again.` };
    const base = await baseUrl(environmentId).catch(() => null);
    if (base === null) return "later";
    let shownAt = 0;
    const onProgress = (percent: number) => {
      const now = performance.now();
      if (now - shownAt < PROGRESS_MS) return;
      shownAt = now;
      show(environmentId, id, { state: "uploading", percent });
    };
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
            try: async (signal) => {
              const status = await sendFile(
                url,
                { bytes, mimeType },
                AbortSignal.any([signal, AbortSignal.timeout(UPLOAD_TIMEOUT_MS)]),
                onProgress,
              );
              if (status < 200 || status > 299)
                throw new UploadFailed({ file: name, refused: true });
            },
            catch: (cause) =>
              isUploadFailed(cause) ? cause : new UploadFailed({ file: name, refused: false }),
          }),
      }),
    );
    if (result.status === "uploaded")
      return { type, id: ChatAttachmentId.make(result.attachmentId), name, mimeType, sizeBytes };
    if (result.attachmentId) remove(environmentId, result.attachmentId);
    if (result.step === "mint" && !shouldRetryThreadOutboxDelivery(result.error))
      return { refused: errorSentence(result.error, "The server", `${name} was refused.`) };
    return isUploadFailed(result.error) && result.error.refused
      ? { refused: result.error.message }
      : "later";
  };

  const one = (environmentId: EnvironmentId, file: StoredAttachment): Promise<Uploaded> => {
    const key = keyOf(environmentId, file);
    const known = uploaded.get(key);
    if (known && performance.now() - known.at < KEPT_MS) return Promise.resolve(known.attachment);
    const now = running.get(key);
    if (now) return now;
    show(environmentId, file.id, { state: "uploading", percent: 0 });
    const work = send(environmentId, file)
      .catch((): Uploaded => ({ refused: `${file.name} could not be uploaded.` }))
      .then((result) => {
        running.delete(key);
        if (typeof result === "object" && "id" in result) {
          uploaded.set(key, { attachment: result, at: performance.now() });
          show(environmentId, file.id, { state: "uploaded" });
          tidy();
        } else if (result !== "later")
          show(environmentId, file.id, { state: "failed", message: result.refused });
        else if (connected(environmentId))
          show(environmentId, file.id, {
            state: "failed",
            message: `${file.name} did not get through.`,
          });
        else show(environmentId, file.id, { state: "waiting" });
        return result;
      });
    running.set(key, work);
    return work;
  };

  /** Removes from the servers what no draft and no message holds any more. */
  const tidy = () => {
    const sending = input.sending();
    for (const [key, { attachment }] of uploaded) {
      const at = key.lastIndexOf(":");
      const id = key.slice(at + 1);
      const environmentId = key.slice(0, at) as EnvironmentId;
      if (isWanted(environmentId, id) || sending.has(id)) continue;
      uploaded.delete(key);
      remove(environmentId, attachment.id);
    }
  };

  const start = ({ environmentId, file }: WantedFile) => {
    if (connected(environmentId)) void one(environmentId, file);
    else show(environmentId, file.id, { state: "waiting" });
  };

  return {
    states,
    want: (next) => {
      const before = wanted;
      wanted = new Map(next.map((entry) => [entry.file.id, entry]));
      const now = states.get().files;
      const left = Object.entries(now).filter(([id]) => wanted.has(id));
      if (left.length < Object.keys(now).length) states.set({ files: Object.fromEntries(left) });
      tidy();
      for (const entry of next) {
        const { environmentId } = entry;
        if (!machines.has(environmentId))
          machines.set(
            environmentId,
            registry.subscribe(atoms.presentations.connectionPhaseAtom(environmentId), (phase) => {
              if (phase !== "connected") return;
              for (const waiting of wanted.values())
                if (
                  waiting.environmentId === environmentId &&
                  states.get().files[waiting.file.id]?.state === "waiting"
                )
                  start(waiting);
            }),
          );
        if (before.get(entry.file.id)?.environmentId !== environmentId) start(entry);
      }
    },
    retry: (id) => {
      const entry = wanted.get(id);
      if (entry && states.get().files[id]?.state !== "uploaded") start(entry);
    },
    drop: (attachments) => {
      const ids = new Set(attachments.map(({ id }) => id));
      for (const key of uploaded.keys())
        if (ids.has(key.slice(key.lastIndexOf(":") + 1))) uploaded.delete(key);
      files.drop(attachments);
    },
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
    close: () => {
      for (const stop of machines.values()) stop();
    },
  };
}
