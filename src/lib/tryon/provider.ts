import "server-only";
import { randomUUID } from "node:crypto";
import { Clothsy } from "clothsy-ai";
import { env, isClothsyMock } from "@/lib/env";

export type ProviderName = "clothsy" | "mock";
export type ProviderStatus = { status: "pending" | "success" | "failed"; resultUrl: string | null; message?: string };
export type ImageFile = { bytes: Buffer; contentType: "image/jpeg" | "image/png" };

export interface TryOnProvider {
  readonly name: ProviderName;
  /** Upload an image and get an id for `create`. Clothsy keeps uploads for 24 h; uploads are free. */
  upload(image: ImageFile, kind: "person" | "garment"): Promise<string>;
  create(input: { personImageId: string; garmentImageId: string; title: string; idempotencyKey: string }): Promise<{ id: string }>;
  retrieve(id: string): Promise<ProviderStatus>;
  credits?(): Promise<number | null>;
}

/**
 * One line of JSON per event, so the dev log shows the fields (it prints a bare object as "{}").
 * Never pass the API key, image bytes or a result URL: result URLs are public for 24 h.
 */
export function logTryon(event: string, data: Record<string, unknown>) {
  console.info(`[tryon] ${event} ${JSON.stringify(data)}`);
}

/** Result URLs are public links to a shopper's likeness: log only where they point. */
const redactUrl = (url: string | null) => {
  if (!url) return null;
  if (url.startsWith("data:")) return "data:…";
  try {
    return `${new URL(url).origin}/…`;
  } catch {
    return "(unparseable)";
  }
};

class ClothsyProvider implements TryOnProvider {
  readonly name = "clothsy" as const;
  private client = new Clothsy({ apiKey: env().CLOTHSY_API_KEY, timeoutMs: 30_000 });
  // Starting a try-on: no SDK retries. Our queue retries instead, with the same Idempotency-Key,
  // and keeps the 12-per-minute limit, so a retry can never charge twice or burst past it.
  private starter = new Clothsy({ apiKey: env().CLOTHSY_API_KEY, timeoutMs: 30_000, maxRetries: 0 });

  // Uploading the bytes (instead of passing signed storage URLs) means Clothsy never has to reach
  // our storage, so an expired or blocked link can't make it process the wrong image or nothing.
  async upload(image: ImageFile, kind: "person" | "garment") {
    const { id } = await this.client.images.upload(new Uint8Array(image.bytes), {
      contentType: image.contentType,
      filename: `${kind}.${image.contentType === "image/png" ? "png" : "jpg"}`,
    });
    logTryon("upload", { provider: this.name, kind, bytes: image.bytes.length, contentType: image.contentType, imageId: id });
    return id;
  }

  async create(input: { personImageId: string; garmentImageId: string; title: string; idempotencyKey: string }) {
    const request = {
      person: { imageId: input.personImageId },
      garment: { imageId: input.garmentImageId },
      title: input.title.slice(0, 120),
      consent: true as const,
      idempotencyKey: input.idempotencyKey,
    };
    logTryon("request", { provider: this.name, ...request });
    const created = await this.starter.tryons.create(request);
    logTryon("response", { provider: this.name, call: "create", id: created.id, status: created.status });
    return { id: created.id };
  }

  async retrieve(id: string): Promise<ProviderStatus> {
    const t = await this.client.tryons.retrieve(id);
    if (t.status !== "pending") {
      logTryon("response", { provider: this.name, call: "retrieve", id, status: t.status, resultUrl: redactUrl(t.resultUrl), message: t.message ?? null });
    }
    return { status: t.status, resultUrl: t.resultUrl, message: t.message };
  }

  async credits() {
    const c = (await this.client.account.credits()) as unknown;
    if (typeof c === "number") return c;
    if (c && typeof c === "object" && "remaining" in c) return Number((c as { remaining: number }).remaining);
    return null;
  }
}

/**
 * Same interface as Clothsy, no credits spent (PRD build plan: build against a mock until the key arrives).
 * Finishes ~5 s after creation and returns the garment image as the "result": every mock result
 * is labelled MOCK PREVIEW in the UI, and the mock is refused in production outside the demo.
 * Polling doesn't use `retrieve` here: its jobs live in this server's memory, which another
 * serverless instance doesn't have, so the pipeline decides from the row (mockRetrieve).
 */
class MockProvider implements TryOnProvider {
  readonly name = "mock" as const;
  private images = new Map<string, ImageFile>();
  private jobs = new Map<string, { at: number; garmentImageId: string }>();

  async upload(image: ImageFile) {
    const id = `mockimg_${randomUUID()}`;
    this.images.set(id, image);
    return id;
  }

  async create(input: { garmentImageId: string; idempotencyKey: string }) {
    const id = `mock_${input.idempotencyKey}`;
    if (!this.jobs.has(id)) this.jobs.set(id, { at: Date.now(), garmentImageId: input.garmentImageId });
    logTryon("request", { provider: this.name, id });
    return { id };
  }

  async retrieve(id: string): Promise<ProviderStatus> {
    const job = this.jobs.get(id);
    const garment = job && this.images.get(job.garmentImageId);
    if (!job || !garment) return { status: "failed", resultUrl: null, message: "Unknown mock try-on (server restarted?)" };
    if (Date.now() - job.at < 5_000) return { status: "pending", resultUrl: null };
    return { status: "success", resultUrl: `data:${garment.contentType};base64,${garment.bytes.toString("base64")}` };
  }
}

// One instance per kind, kept across hot reloads (the mock's jobs live in memory). The kind is
// chosen on every call: caching the first choice is what kept the mock running after
// CLOTHSY_MOCK was switched off until the dev server restarted.
const g = globalThis as unknown as { __tryonProviders?: Partial<Record<ProviderName, TryOnProvider>> };

function instance(name: ProviderName): TryOnProvider {
  const all = (g.__tryonProviders ??= {});
  return (all[name] ??= name === "mock" ? new MockProvider() : new ClothsyProvider());
}

/** The provider new try-ons use, from the current environment. */
export const activeProviderName = (): ProviderName => (isClothsyMock() ? "mock" : "clothsy");

export function provider(): TryOnProvider {
  return instance(activeProviderName());
}

/** A provider by name, e.g. to read Clothsy's credit balance while the mock is active. */
export const providerNamed = (name: ProviderName) => instance(name);

/** The provider that started a try-on: a mock job must never be polled at Clothsy, or the reverse. */
export function providerFor(providerJobId: string): TryOnProvider {
  return instance(providerJobId.startsWith("mock_") ? "mock" : "clothsy");
}

export const isMockJob = (providerJobId: string | null) => !!providerJobId?.startsWith("mock_");
