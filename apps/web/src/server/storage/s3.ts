import { AwsClient } from "aws4fetch";
import { assertValidKey, type FileStorage, type StoredObject } from "./types";

export interface S3Config {
  /** z. B. `https://fsn1.your-objectstorage.com` (Hetzner, Rechenzentrum in Deutschland). */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * S3-kompatibler Speicher (Pfad-Stil: `<endpoint>/<bucket>/<key>`), signiert mit AWS SigV4.
 * Der Bucket bleibt privat; der Browser lädt nie direkt von dort.
 */
export function createS3Storage(config: S3Config, fetchImpl: typeof fetch = fetch): FileStorage {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
  });
  const base = `${config.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(config.bucket)}`;
  const urlOf = (key: string) => {
    assertValidKey(key);
    return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
  };
  const send = async (url: string, init: RequestInit) => fetchImpl(await client.sign(url, init));
  // Nur Statuscode melden: Antworttexte können Schlüssel (mit IDs) enthalten, aber keine Inhalte loggen.
  const fail = (op: string, status: number) => new Error(`S3 ${op} fehlgeschlagen (Status ${status})`);

  return {
    async put(key, data, contentType) {
      const res = await send(urlOf(key), {
        method: "PUT",
        body: data as BodyInit,
        headers: { "Content-Type": contentType },
      });
      if (!res.ok) throw fail("PUT", res.status);
    },
    async get(key) {
      const res = await send(urlOf(key), { method: "GET" });
      if (res.status === 404) return null;
      if (!res.ok) throw fail("GET", res.status);
      return new Uint8Array(await res.arrayBuffer());
    },
    async delete(key) {
      const res = await send(urlOf(key), { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw fail("DELETE", res.status);
    },
    async list(prefix) {
      const result: StoredObject[] = [];
      let token: string | undefined;
      do {
        const params = new URLSearchParams({ "list-type": "2", prefix });
        if (token) params.set("continuation-token", token);
        const res = await send(`${base}?${params}`, { method: "GET" });
        if (!res.ok) throw fail("LIST", res.status);
        const parsed = parseListResponse(await res.text());
        result.push(...parsed.objects);
        token = parsed.nextToken;
      } while (token);
      return result;
    },
  };
}

const decodeXml = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Minimaler Parser für ListObjectsV2 (nur Key, LastModified, NextContinuationToken). */
export function parseListResponse(xml: string): { objects: StoredObject[]; nextToken?: string } {
  const objects: StoredObject[] = [];
  for (const [, body = ""] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(body)?.[1];
    const modified = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(body)?.[1];
    if (key) objects.push({ key: decodeXml(key), lastModified: new Date(modified ?? 0) });
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
  return { objects, nextToken: truncated && next ? decodeXml(next) : undefined };
}
