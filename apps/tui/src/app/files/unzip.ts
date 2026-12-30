/** Opens a ZIP with T3's own limits for size, number and expansion. The library comes with the first one. */
import type { ZipEntry } from "@t3tools/client-runtime/zip/tree";

export type Opened =
  | { readonly ok: true; readonly entries: ReadonlyArray<ZipEntry> }
  | { readonly ok: false; readonly message: string; readonly password: "needed" | "wrong" | null };

export async function unzip(bytes: Uint8Array<ArrayBuffer>, password?: string): Promise<Opened> {
  const [{ ARCHIVE_ENTRY_MAX_BYTES, boundedZip }, { isZipError }, { ZIP_ERROR_MESSAGES }] =
    await Promise.all([
      import("@t3tools/client-runtime/zip/bounded-zip"),
      import("@t3tools/client-runtime/zip/error"),
      import("@t3tools/client-runtime/zip/error-messages"),
    ]);
  try {
    const whole = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const files = await boundedZip(whole, ARCHIVE_ENTRY_MAX_BYTES, { password });
    return {
      ok: true,
      entries: [...files].map(([path, file]) => ({
        path,
        name: path.replace(/\/$/u, "").split("/").at(-1) ?? path,
        isDirectory: file.directory,
        sizeBytes: file.bytes.length,
        mimeType: "",
        bytes: file.bytes,
      })),
    };
  } catch (error) {
    const code = isZipError(error) ? error.code : null;
    return {
      ok: false,
      message: code ? ZIP_ERROR_MESSAGES[code] : "This archive could not be opened.",
      password:
        code === "password-required" ? "needed" : code === "password-incorrect" ? "wrong" : null,
    };
  }
}
