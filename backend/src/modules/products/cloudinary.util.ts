/**
 * Product images live on Cloudinary. The browser uploads straight to Cloudinary
 * using a short-lived signature from this server, so the API secret never
 * leaves the backend and no image data passes through the API.
 *
 * Needs three settings in the backend environment:
 *   CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
 *
 * No SDK is used: Cloudinary's signature is a SHA-1 of the sorted upload
 * parameters plus the API secret.
 */
import { createHash } from "node:crypto";
import { AppError, ErrorCode } from "@core/errors/errors";

const FOLDER = "zoho/products";
const ALLOWED_FORMATS = "jpg,png,webp";

function config() {
  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim(),
    apiKey: process.env.CLOUDINARY_API_KEY?.trim(),
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim(),
  };
}

/** Parameters the browser needs to upload one image directly to Cloudinary. */
export function createUploadSignature() {
  const { cloudName, apiKey, apiSecret } = config();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError(
      ErrorCode.INTERNAL_ERROR,
      503,
      "Image uploads are not set up. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET to the backend settings.",
    );
  }
  const timestamp = Math.floor(Date.now() / 1000);
  // Parameters are signed in alphabetical order, exactly as they are sent.
  const toSign = `allowed_formats=${ALLOWED_FORMATS}&folder=${FOLDER}&timestamp=${timestamp}`;
  const signature = createHash("sha1").update(toSign + apiSecret).digest("hex");
  return {
    cloudName,
    apiKey,
    timestamp,
    folder: FOLDER,
    allowedFormats: ALLOWED_FORMATS,
    signature,
  };
}

/**
 * An image link must be https. When Cloudinary is configured it must also
 * come from our own cloud, so a product cannot point at an arbitrary site.
 */
export function isTrustedImageUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const { cloudName } = config();
  if (cloudName) {
    return (
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${cloudName}/`)
    );
  }
  return true;
}
