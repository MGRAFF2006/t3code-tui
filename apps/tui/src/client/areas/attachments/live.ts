/** The bytes behind attachments and behind the images of tool calls. */
// oxlint-disable effecttsgo/global-fetch -- asset addresses are signed; the shared client would add its own headers
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import {
  resolveViewedImageAsset,
  workEntryViewedImagePath,
} from "@t3tools/client-runtime/work-log/presentation";
import { turnItemOutputImages } from "@t3tools/client-runtime/work-log/item-detail";
import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { AssetResource } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";
import { type Asker, ask } from "../../ask.ts";
import type { AttachmentFiles } from "../../attachments.ts";
import { failure } from "../../errors.ts";
import type { Failure } from "../../types.ts";
import { boundedBytes, MOST_BYTES } from "./download.ts";
import type { AttachmentArea, ToolImage, ToolImages } from "./types.ts";

const DOWNLOAD_MS = 60_000;

/** `lost` is what the person reads when the file cannot be fetched. */
export async function downloadAsset(
  services: Asker,
  environmentId: EnvironmentId,
  resource: AssetResource,
  lost: string,
): Promise<{ readonly ok: true; readonly bytes: Uint8Array } | Failure> {
  const { atoms, registry } = services;
  const address = await ask(services, atoms.createAssetUrl, environmentId, { resource }, lost);
  if (!address.ok) return address;
  const base = Option.getOrNull(
    registry.get(atoms.session.preparedConnectionValueAtom(environmentId)),
  )?.httpBaseUrl;
  const url = base === undefined ? null : resolveAssetUrl(base, address.value.relativeUrl);
  if (url === null) return failure(lost);
  try {
    const response = await globalThis.fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(DOWNLOAD_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return failure(lost);
    }
    const bytes = await boundedBytes(response);
    return bytes === null
      ? failure(`${lost} It is larger than ${Math.round(MOST_BYTES / 1024 ** 2)} MB.`)
      : { ok: true, bytes };
  } catch {
    return failure(lost);
  }
}

export const createAttachments = (
  services: Asker,
  files: Pick<AttachmentFiles, "read">,
): AttachmentArea => ({
  attachmentBytes: async (environmentId, attachment) => {
    // What was attached here is still here until its message has arrived.
    const own = await files.read(attachment).catch(() => null);
    return own === null
      ? downloadAsset(
          services,
          environmentId,
          { _tag: "attachment", attachmentId: attachment.id },
          `${attachment.name} could not be fetched.`,
        )
      : { ok: true, bytes: new Uint8Array(own) };
  },
});

export async function toolImages(
  services: Asker,
  environmentId: EnvironmentId,
  activity: ThreadFeedActivity,
  item: OrchestrationV2TurnItem,
  workspaceRoot: string | null,
): Promise<ToolImages> {
  const { threadId } = item;
  const path = workEntryViewedImagePath(activity.workEntry);
  const viewed = path === null ? null : resolveViewedImageAsset(path, { threadId, workspaceRoot });
  const wanted: ReadonlyArray<{ readonly name: string; readonly resource: AssetResource }> = [
    ...(viewed ? [{ name: viewed.alt, resource: viewed.resource }] : []),
    ...turnItemOutputImages(item).map((resource) => ({
      name: `Image ${resource.index + 1}`,
      resource,
    })),
  ];
  const images: Array<ToolImage> = [];
  for (const { name, resource } of wanted) {
    const read = await downloadAsset(
      services,
      environmentId,
      resource,
      `${name} could not be fetched.`,
    );
    if (!read.ok) return read;
    images.push({ name, bytes: read.bytes });
  }
  return { ok: true, images };
}
