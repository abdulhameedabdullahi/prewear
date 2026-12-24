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
    allowsCustom: form.get("allowsCustom") === "on" || form.get("allowsCustom") === "true",
    minOrderPieces: form.get("minOrderPieces") || undefined,
    breakEvenPieces: form.get("breakEvenPieces") || undefined,
    moneyNeededNgn: String(form.get("moneyNeededNgn") ?? "").replace(/\D/g, "") || undefined,
  });
  if (!fields.success) throw new HttpError(422, fields.error.issues[0]?.message ?? "Invalid design", "INVALID");
  return fields.data;
}
