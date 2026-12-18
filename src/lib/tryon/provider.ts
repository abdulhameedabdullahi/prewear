import "server-only";
import { Clothsy } from "clothsy-ai";
import { env, useClothsyMock } from "@/lib/env";

export type ProviderStatus = { status: "pending" | "success" | "failed"; resultUrl: string | null; message?: string };

export interface TryOnProvider {
  readonly name: "clothsy" | "mock";
  create(input: { personUrl: string; garmentUrl: string; title: string; idempotencyKey: string }): Promise<{ id: string }>;
  retrieve(id: string): Promise<ProviderStatus>;
  credits?(): Promise<number | null>;
}

class ClothsyProvider implements TryOnProvider {
  readonly name = "clothsy" as const;
  private client = new Clothsy({ apiKey: env().CLOTHSY_API_KEY, timeoutMs: 30_000 });

  async create(input: { personUrl: string; garmentUrl: string; title: string; idempotencyKey: string }) {
    const created = await this.client.tryons.create({
      person: { url: input.personUrl },
      garment: { url: input.garmentUrl },
      title: input.title.slice(0, 120),
      consent: true,
      idempotencyKey: input.idempotencyKey,
    });
    return { id: created.id };
  }

  async retrieve(id: string): Promise<ProviderStatus> {
    const t = await this.client.tryons.retrieve(id);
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
 * Finishes ~5 s after creation and returns the garment image as the "result".
 */
class MockProvider implements TryOnProvider {
  readonly name = "mock" as const;
  private jobs = new Map<string, { at: number; garmentUrl: string }>();

  async create(input: { garmentUrl: string; idempotencyKey: string }) {
    const id = `mock_${input.idempotencyKey}`;
    if (!this.jobs.has(id)) this.jobs.set(id, { at: Date.now(), garmentUrl: input.garmentUrl });
    return { id };
  }

  async retrieve(id: string): Promise<ProviderStatus> {
    const job = this.jobs.get(id);
    if (!job) return { status: "failed", resultUrl: null, message: "Unknown mock try-on (server restarted?)" };
    if (Date.now() - job.at < 5_000) return { status: "pending", resultUrl: null };
    return { status: "success", resultUrl: job.garmentUrl };
  }
}

const g = globalThis as unknown as { __tryonProvider?: TryOnProvider };

export function provider(): TryOnProvider {
  g.__tryonProvider ??= useClothsyMock() ? new MockProvider() : new ClothsyProvider();
  return g.__tryonProvider;
}
