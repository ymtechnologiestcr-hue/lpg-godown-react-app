const DEFAULT_BLOB_BASE_URL =
  "https://8uvirgh5sxynrn6o.public.blob.vercel-storage.com";

export const BLOB_BASE_URL = (
  process.env.EXPO_PUBLIC_BLOB_BASE_URL || DEFAULT_BLOB_BASE_URL
).replace(/\/+$/, "");

const ABSOLUTE_OR_LOCAL_URI_REGEX =
  /^(https?:\/\/|file:\/\/|content:\/\/|blob:|data:|ph:\/\/|assets-library:\/\/)/i;

/**
 * Resolves any stored media path into a loadable URL.
 * Relative paths (e.g. `/uploads/supporting-documents/...` or `uploads/...`)
 * are joined with the Vercel Blob public storage base URL.
 */
export const resolveMediaUrl = (value?: string | null): string | null => {
  if (!value) return null;

  const trimmed = String(value).trim();
  if (!trimmed) return null;

  if (ABSOLUTE_OR_LOCAL_URI_REGEX.test(trimmed)) {
    return trimmed;
  }

  return `${BLOB_BASE_URL}/${trimmed.replace(/^\/+/, "")}`;
};

/**
 * Returns true when the URI points to a device-local file/blob picked on the
 * client that still needs to be uploaded to cloud storage.
 */
export const isLocalUploadUri = (value?: string | null): boolean => {
  if (!value) return false;

  const trimmed = String(value).trim();
  if (!trimmed) return false;

  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith("/uploads/") ||
    trimmed.startsWith("uploads/")
  ) {
    return false;
  }

  return true;
};
