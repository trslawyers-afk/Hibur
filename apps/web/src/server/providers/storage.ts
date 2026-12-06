import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { S3Upload } from "livekit-server-sdk";
import { env } from "@/server/env";

/**
 * Storage abstraction for recordings (and later transcripts).
 * Swap the implementation by changing STORAGE_PROVIDER in .env.
 */
export interface StorageProvider {
  readonly id: string;
  /** Make sure the bucket/folder exists */
  ensureReady(): Promise<void>;
  /** Returns a stream of the object (supports HTTP Range for video seeking) */
  getObject(key: string, range?: string): Promise<{ body: ReadableStream; contentLength?: number; contentRange?: string; contentType?: string }>;
  deleteObject(key: string): Promise<void>;
  /** Upload target handed to LiveKit Egress so it writes recordings directly to storage */
  egressUpload(): S3Upload;
}

class S3StorageProvider implements StorageProvider {
  readonly id = "s3";
  private client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  });

  async ensureReady() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
    }
  }

  async getObject(key: string, range?: string) {
    const out = await this.client.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Range: range }));
    return {
      body: out.Body!.transformToWebStream(),
      contentLength: out.ContentLength,
      contentRange: out.ContentRange,
      contentType: out.ContentType,
    };
  }

  async deleteObject(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  }

  egressUpload() {
    return new S3Upload({
      accessKey: env.S3_ACCESS_KEY,
      secret: env.S3_SECRET_KEY,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      bucket: env.S3_BUCKET,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    });
  }
}

let instance: StorageProvider | null = null;
export function storage(): StorageProvider {
  instance ??= new S3StorageProvider();
  return instance;
}
