import { S3Client } from "@aws-sdk/client-s3";

import { httpsBase } from "./photoFiles";
import { HttpError } from "./serverAuth";

const configuration = () => ({
  endpoint: process.env.R2_ENDPOINT?.trim(),
  bucket: process.env.R2_BUCKET_NAME?.trim(),
  accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim(),
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim(),
  publicBase: process.env.R2_PUBLIC_BASE_URL?.trim(),
});

/** Any R2 setting counts, so partial configuration cannot re-enable legacy orphan deletion. */
export function r2Configured(): boolean {
  return Object.values(configuration()).some(Boolean);
}

let connection: { client: S3Client; bucket: string } | undefined;

/** Server-side S3 connection. Public delivery is not needed for bucket usage. */
export function r2BucketClient(): { client: S3Client; bucket: string } {
  if (connection) return connection;
  const { endpoint, bucket, accessKeyId, secretAccessKey } = configuration();
  const url = httpsBase(endpoint);
  if (!url || url.pathname !== "/" || url.port || !url.hostname.endsWith(".r2.cloudflarestorage.com") || !bucket || !accessKeyId || !secretAccessKey) {
    throw new HttpError(500, "R2 storage is not configured. Check R2_ENDPOINT, R2_BUCKET_NAME, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY.");
  }
  const client = new S3Client({
    endpoint: url.origin,
    region: "auto",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return connection = { client, bucket };
}

export function r2PhotoStore(): { client: S3Client; bucket: string; publicBaseUrl: string } {
  const base = httpsBase(configuration().publicBase);
  if (!base || base.hostname.endsWith(".r2.cloudflarestorage.com")) {
    throw new HttpError(500, "R2 photo delivery is not configured. Set R2_PUBLIC_BASE_URL to the public bucket URL.");
  }
  return { ...r2BucketClient(), publicBaseUrl: base.href.replace(/\/$/, "") };
}
