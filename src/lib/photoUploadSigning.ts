import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import type { UploadObject } from "./photoUpload";

export async function signUploadObject(client: S3Client, bucket: string, object: UploadObject) {
  const headers = {
    "Content-Type": object.contentType,
    "Content-Length": String(object.bytes),
    "If-None-Match": "*",
  };
  const url = await getSignedUrl(client, new PutObjectCommand({
    Bucket: bucket,
    Key: object.key,
    ContentType: headers["Content-Type"],
    ContentLength: object.bytes,
    IfNoneMatch: headers["If-None-Match"],
  }), {
    expiresIn: 5 * 60,
    signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
  });

  return { url, headers };
}
