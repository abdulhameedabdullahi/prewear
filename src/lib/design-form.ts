import { HttpError } from "@/lib/http";
import { designFields } from "@/lib/validation/schemas";

const splitList = (v: FormDataEntryValue | null) =>
  typeof v === "string"
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** The design editor's fields, from its multipart form, validated. Shared by add and edit. */
export function parseDesignForm(form: FormData) {
  const fields = designFields.safeParse({
    title: form.get("title"),
    description: form.get("description") || undefined,
    priceNgn: form.get("priceNgn"),
    audience: form.get("audience") || undefined,
    colourways: splitList(form.get("colourways")),
    sizes: splitList(form.get("sizes")),
    sampleSize: String(form.get("sampleSize") ?? "").trim() || undefined,
    allowsCustom: form.get("allowsCustom") === "on" || form.get("allowsCustom") === "true",
    minOrderPieces: form.get("minOrderPieces") || undefined,
    breakEvenPieces: form.get("breakEvenPieces") || undefined,
    moneyNeededNgn: String(form.get("moneyNeededNgn") ?? "").replace(/\D/g, "") || undefined,
  });
  if (!fields.success) throw new HttpError(422, fields.error.issues[0]?.message ?? "Invalid design", "INVALID");
  const f = fields.data;
  // The sample size must be one of the sizes on offer (written as the list writes it).
  const sample = f.sampleSize && f.sizes.find((s) => s.toLowerCase() === f.sampleSize!.toLowerCase());
  if (f.sampleSize && !sample) throw new HttpError(422, `Sample size ${f.sampleSize} isn’t one of your sizes`, "INVALID");
  return { ...f, sampleSize: sample || null };
}

/**
 * "Let customers suggest other colours" (on by default). The form sends a hidden "off" before the
 * checkbox's "on", so an unticked box still says so and a form without the field keeps it on.
 */
export function allowSuggestions(form: FormData) {
  const values = form.getAll("allowSuggestions");
  return values.length === 0 || values.includes("on");
}
