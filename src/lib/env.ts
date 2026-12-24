import "server-only";
import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  CLOTHSY_API_KEY: z.string().optional(),
  CLOTHSY_MOCK: z.string().optional(),
  CREDIT_HARD_STOP: z.coerce.number().int().positive().default(95),
  /**
   * Judge mode: a shopper who opens a campaign link with ?judge=<this code> has the per-shopper
   * try-on caps lifted for that session only. Unset = judge mode off. Use 8+ characters.
   */
  JUDGE_CODE: z.string().min(8).optional(),
  PAYSTACK_SECRET_KEY: z
    .string()
    .refine((k) => k === "" || k.startsWith("sk_test_"), "PreWear runs Paystack in test mode only")
    .optional(),
  HASH_SALT: z.string().min(16),
  CRON_SECRET: z.string().min(8),
  ADMIN_EMAILS: z.string().default(""),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

/** Validated server environment. Throws a readable error on first use if anything is missing. */
export function env(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export const isClothsyMock = () => env().CLOTHSY_MOCK === "1" || !env().CLOTHSY_API_KEY;
