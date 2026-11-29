import {
  hasExpectedFileSignature,
  normalizeAllowedMime,
  readBoundedMedia,
  validateMediaMimeAndSize,
} from "../_shared/wa-media-validation.ts";

Deno.test("media allowlist rejects unsupported types and oversized images", () => {
  if (normalizeAllowedMime("image/png; charset=binary") !== "image/png") {
    throw new Error("Expected image MIME normalization");
  }
  if (normalizeAllowedMime("application/x-msdownload") !== null) {
    throw new Error("Unexpected executable MIME acceptance");
  }
  validateMediaMimeAndSize("image/png", 5 * 1024 * 1024);
  let rejected = false;
  try {
    validateMediaMimeAndSize("image/png", 5 * 1024 * 1024 + 1);
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Expected oversized image rejection");
});

Deno.test("streamed media is stopped when the actual body exceeds its limit", async () => {
  const response = new Response(new Uint8Array(5 * 1024 * 1024 + 1));
  let rejected = false;
  try {
    await readBoundedMedia(response, "image/png");
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Expected streamed size rejection");
});

Deno.test("file signature must agree with the declared MIME type", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!hasExpectedFileSignature(png, "image/png")) throw new Error("Valid PNG signature was rejected");
  if (hasExpectedFileSignature(png, "application/pdf")) throw new Error("Mismatched file type was accepted");
});