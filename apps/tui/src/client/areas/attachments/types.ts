import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Failure } from "../../types.ts";

/** How the copy of a draft's file on the thread's machine stands. A message waits for it by itself. */
export type Upload =
  /** The machine is not connected. It goes up once it is. */
  | { readonly state: "waiting" }
  | { readonly state: "uploading"; readonly percent: number }
  | { readonly state: "uploaded" }
  | { readonly state: "failed"; readonly message: string };

/** By attachment id. */
export type UploadStates = Readonly<Record<string, Upload>>;

export interface AttachmentArea {
  /** The file itself, of a sent message as well as of a draft, a queued or an unconfirmed one. */
  attachmentBytes(
    environmentId: EnvironmentId,
    attachment: Attachment,
  ): Promise<{ readonly ok: true; readonly bytes: Uint8Array } | Failure>;
}

/** An image a tool call opened or brought back. */
export interface ToolImage {
  readonly name: string;
  readonly bytes: Uint8Array;
}
export type ToolImages = { readonly ok: true; readonly images: ReadonlyArray<ToolImage> } | Failure;
