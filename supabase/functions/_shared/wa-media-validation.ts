const MIME_LIMITS: Record<string, number> = {
  "image/jpeg": 5 * 1024 * 1024,
  "image/png": 5 * 1024 * 1024,
  "image/webp": 1 * 1024 * 1024,
  "image/gif": 5 * 1024 * 1024,
  "video/mp4": 16 * 1024 * 1024,
  "video/3gpp": 16 * 1024 * 1024,
  "audio/aac": 16 * 1024 * 1024,
  "audio/amr": 16 * 1024 * 1024,
  "audio/mpeg": 16 * 1024 * 1024,
  "audio/mp4": 16 * 1024 * 1024,
  "audio/ogg": 16 * 1024 * 1024,
  "audio/opus": 16 * 1024 * 1024,
  "application/pdf": 50 * 1024 * 1024,
  "application/msword": 50 * 1024 * 1024,
  "application/vnd.ms-excel": 50 * 1024 * 1024,
  "application/vnd.ms-powerpoint": 50 * 1024 * 1024,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": 50 * 1024 * 1024,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": 50 * 1024 * 1024,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": 50 * 1024 * 1024,
  "text/plain": 10 * 1024 * 1024,
  "text/csv": 10 * 1024 * 1024,
  "application/zip": 50 * 1024 * 1024,
};

const OFFICE_MIMES = new Set([
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export function normalizeAllowedMime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const mime = value.split(";", 1)[0]?.trim().toLowerCase();
  return mime && MIME_LIMITS[mime] !== undefined ? mime : null;
}

export function validateMediaMimeAndSize(mimeValue: unknown, size?: number): string {
  const mime = normalizeAllowedMime(mimeValue);
  if (!mime) throw new Error("Unsupported media type");
  const limit = MIME_LIMITS[mime];
  if (limit === undefined) throw new Error("Unsupported media type");
  if (size !== undefined && (!Number.isSafeInteger(size) || size < 0 || size > limit)) {
    throw new Error("Media size exceeds its allowed limit");
  }
  return mime;
}

export async function readBoundedMedia(response: Response, mimeValue: unknown): Promise<Uint8Array> {
  const mime = validateMediaMimeAndSize(mimeValue);
  const limit = MIME_LIMITS[mime];
  if (limit === undefined) throw new Error("Unsupported media type");

  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    const declaredSize = Number(contentLength);
    if (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > limit) {
      throw new Error("Media size exceeds its allowed limit");
    }
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Media response has no body");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error("Media size exceeds its allowed limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

export function hasExpectedFileSignature(bytes: Uint8Array, mimeValue: unknown): boolean {
  const mime = normalizeAllowedMime(mimeValue);
  if (!mime || bytes.byteLength === 0) return false;
  if (mime === "image/jpeg") return startsWith(bytes, [0xff, 0xd8, 0xff]);
  if (mime === "image/png") return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mime === "image/webp") return ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";
  if (mime === "image/gif") return ["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6));
  if (mime === "application/pdf") return ascii(bytes, 0, 5) === "%PDF-";
  if (mime.startsWith("video/") || mime === "audio/mp4") return ascii(bytes, 4, 4) === "ftyp";
  if (mime === "audio/ogg" || mime === "audio/opus") return ascii(bytes, 0, 4) === "OggS";
  if (mime === "audio/amr") return ascii(bytes, 0, 6) === "#!AMR\n";
  if (mime === "audio/aac") return bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0;
  if (mime === "audio/mpeg") return ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0);
  if (mime === "text/plain" || mime === "text/csv") {
    if (bytes.slice(0, Math.min(bytes.length, 8192)).includes(0)) return false;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.slice(0, Math.min(bytes.length, 8192)));
      return true;
    } catch {
      return false;
    }
  }
  if (mime === "application/zip" || OFFICE_MIMES.has(mime)) {
    return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  return false;
}