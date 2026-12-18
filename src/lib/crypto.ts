import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

export const sha256 = (data: string | Buffer | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

/** Salted hash for values we must never store raw (IPs, session tokens). */
export const saltedHash = (value: string) =>
  createHmac("sha256", env().HASH_SALT).update(value).digest("hex");

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}
