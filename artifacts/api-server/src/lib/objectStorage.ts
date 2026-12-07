import { Readable } from "node:stream";
import { Storage, type File } from "@google-cloud/storage";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

// Keep credentials delegated to Replit's object-storage sidecar.
const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

function parseObjectPath(path: string) {
  const parts = path.replace(/^\/+/, "").split("/");
  if (parts.length < 2 || !parts[0] || !parts.slice(1).join("/")) {
    throw new Error("Invalid public object path");
  }
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

async function signUploadUrl(bucketName: string, objectName: string) {
  const response = await fetch(`${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "PUT",
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("Failed to sign the object upload URL");
  const result = await response.json() as { signed_url?: unknown };
  if (typeof result.signed_url !== "string") throw new Error("Object storage returned an invalid upload URL");
  return result.signed_url;
}

export class PublicObjectStorage {
  private publicPaths() {
    const paths = [...new Set((process.env.PUBLIC_OBJECT_SEARCH_PATHS || "")
      .split(",").map((path) => path.trim()).filter(Boolean))];
    if (!paths.length) throw new Error("Public object storage is not configured");
    return paths;
  }

  async createParticleUploadUrl(imagePath: string) {
    const firstPublicPath = this.publicPaths()[0];
    const { bucketName, objectName } = parseObjectPath(`${firstPublicPath}/${imagePath}`);
    return signUploadUrl(bucketName, objectName);
  }

  async findParticleAsset(imagePath: string): Promise<File | null> {
    if (!/^card-particle-effects\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.apng$/.test(imagePath)) return null;
    for (const publicPath of this.publicPaths()) {
      const { bucketName, objectName } = parseObjectPath(`${publicPath}/${imagePath}`);
      const file = objectStorageClient.bucket(bucketName).file(objectName);
      const [exists] = await file.exists();
      if (exists) return file;
    }
    return null;
  }

  async responseFor(file: File): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size || 0);
    if (size < 1 || size > 8 * 1024 * 1024 || metadata.contentType !== "image/apng") {
      throw new Error("Stored particle asset metadata is invalid");
    }
    const headers: Record<string, string> = {
      "Content-Type": "image/apng",
      "Cache-Control": "public, max-age=3600, immutable",
      "X-Content-Type-Options": "nosniff",
    };
    if (metadata.size) headers["Content-Length"] = String(metadata.size);
    const stream = Readable.toWeb(file.createReadStream()) as ReadableStream<Uint8Array>;
    return new Response(stream, { headers });
  }
}
