const naira = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

/** ₦12,500 */
export const formatNaira = (amount: number) => naira.format(amount).replace("NGN", "₦").replace(/\s/g, "");

export const depositFor = (priceNgn: number, depositPct: number) =>
  Math.max(100, Math.round((priceNgn * depositPct) / 100));

export function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export const formatDate = (d: string | Date) =>
  new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });

/** Abbreviated naira for dashboard cards only: ₦287k, ₦1.4m. Use formatNaira everywhere else. */
export function formatNairaShort(amount: number) {
  if (amount < 100_000) return formatNaira(amount);
  if (amount < 1_000_000) return `₦${Math.round(amount / 1000)}k`;
  return `₦${(amount / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
}
