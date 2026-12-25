import { fileTypeFromBuffer } from "file-type";
import { limits } from "@/shared/config/limits";
import { BlockedError } from "@/shared/errors";

export type AllowedMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | "application/dicom";

export interface CheckedFile {
  bytes: Uint8Array;
  mimeType: AllowedMime;
  extension: string;
}

/**
 * Checks the real type from the content (not the extension), size, empty,
 * damaged, password-protected and executable files, and removes location data
 * (EXIF) from photos by re-encoding them.
 */
export async function checkUpload(
  input: Uint8Array,
  opts: { allowed?: readonly AllowedMime[]; maxBytes?: number } = {},
): Promise<CheckedFile> {
  const allowed = opts.allowed ?? (limits.file.allowedMime as readonly AllowedMime[]);
  const maxBytes = opts.maxBytes ?? limits.file.maxBytes;
  if (input.byteLength === 0) throw new BlockedError("FILE_EMPTY", "v.file.empty", "file");
  if (input.byteLength > maxBytes) throw new BlockedError("FILE_TOO_LARGE", "v.file.tooLarge", "file", { mb: Math.round(maxBytes / 1_048_576) });
  const head = Buffer.from(input.subarray(0, 4));
  if (head.subarray(0, 2).toString("latin1") === "MZ" || head.toString("hex") === "7f454c46") {
    throw new BlockedError("FILE_EXECUTABLE", "v.file.type", "file");
  }
  const detected = await fileTypeFromBuffer(input);
  let mime = detected?.mime as string | undefined;
  // DICOM: 128-byte preamble then "DICM"
  if (!mime && input.byteLength > 132 && Buffer.from(input.subarray(128, 132)).toString("latin1") === "DICM") mime = "application/dicom";
  if (!mime || !(allowed as readonly string[]).includes(mime)) throw new BlockedError("FILE_TYPE", "v.file.type", "file");

  if (mime === "application/pdf") {
    const text = Buffer.from(input).toString("latin1");
    if (!text.includes("%%EOF")) throw new BlockedError("FILE_DAMAGED", "v.file.damaged", "file");
    if (/\/Encrypt\s/.test(text)) throw new BlockedError("FILE_PASSWORD", "v.file.password", "file");
    return { bytes: input, mimeType: "application/pdf", extension: "pdf" };
  }
  if (mime === "application/dicom") return { bytes: input, mimeType: "application/dicom", extension: "dcm" };

  // Images: decode fully (catches damaged files) and re-encode, which drops EXIF/GPS.
  const sharp = (await import("sharp")).default;
  try {
    const img = sharp(Buffer.from(input), { failOn: "error" }).rotate();
    const out =
      mime === "image/png" ? await img.png().toBuffer() : mime === "image/webp" ? await img.webp({ quality: 85 }).toBuffer() : await img.jpeg({ quality: 85 }).toBuffer();
    return { bytes: new Uint8Array(out), mimeType: mime as AllowedMime, extension: mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg" };
  } catch {
    throw new BlockedError("FILE_DAMAGED", "v.file.damaged", "file");
  }
}
