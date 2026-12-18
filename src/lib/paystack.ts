import "server-only";
import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { safeEqual } from "@/lib/crypto";

const BASE = "https://api.paystack.co";

function key() {
  const k = env().PAYSTACK_SECRET_KEY;
  if (!k) throw new HttpError(503, "Deposits are not set up yet", "PAYSTACK_MISSING");
  return k;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", ...init?.headers },
  });
  const body = (await res.json()) as { status: boolean; message: string; data: T };
  if (!res.ok || !body.status) throw new HttpError(502, `Paystack: ${body.message}`, "PAYSTACK_ERROR");
  return body.data;
}

export const isPaystackConfigured = () => Boolean(env().PAYSTACK_SECRET_KEY);

/** Amounts are naira in PreWear, kobo at Paystack. */
export function initializeTransaction(input: {
  email: string;
  amountNgn: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}) {
  return call<{ authorization_url: string; access_code: string; reference: string }>("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      amount: input.amountNgn * 100,
      currency: "NGN",
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: ["card", "bank_transfer", "ussd"],
      metadata: input.metadata,
    }),
  });
}

export function verifyTransaction(reference: string) {
  return call<{ status: "success" | "failed" | "abandoned" | string; amount: number; reference: string }>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
}

export function refundTransaction(reference: string) {
  return call<{ status: string }>("/refund", { method: "POST", body: JSON.stringify({ transaction: reference }) });
}

/** x-paystack-signature is HMAC-SHA512 of the raw body with the secret key. */
export function verifyWebhookSignature(rawBody: string, signature: string | null) {
  if (!signature) return false;
  const expected = createHmac("sha512", key()).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}
