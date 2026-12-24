// Men's, women's and unisex designs. Pure, so it is unit-tested and shared by the campaign page,
// the try-on start route and the pipeline.

export const AUDIENCES = ["women", "men", "unisex"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** The shopper's "Show me" filter. "all" shows every design. */
export const AUDIENCE_FILTERS = ["women", "men", "all"] as const;
export type AudienceFilter = (typeof AUDIENCE_FILTERS)[number];

export const AUDIENCE_LABEL: Record<Audience, string> = { women: "Women’s", men: "Men’s", unisex: "Unisex" };
export const FILTER_LABEL: Record<AudienceFilter, string> = { women: "Women’s", men: "Men’s", all: "All" };

export const isAudience = (v: unknown): v is Audience => typeof v === "string" && (AUDIENCES as readonly string[]).includes(v);
export const isAudienceFilter = (v: unknown): v is AudienceFilter =>
  typeof v === "string" && (AUDIENCE_FILTERS as readonly string[]).includes(v);

/** Show the filter only when the campaign has designs for more than one audience. */
export function needsAudienceFilter(designs: { audience: Audience }[]) {
  return new Set(designs.map((d) => d.audience)).size > 1;
}

/** Unisex designs match every filter; "all" matches everything. */
export function matchesFilter(audience: Audience, filter: AudienceFilter) {
  return filter === "all" || audience === "unisex" || audience === filter;
}

export function filterDesigns<T extends { audience: Audience }>(designs: T[], filter: AudienceFilter) {
  return designs.filter((d) => matchesFilter(d.audience, filter));
}

/**
 * The product title sent to the try-on service: the audience first, then the design, then the
 * colour of the sample if the name doesn't already say it. "Senator suit" for men in Forest green
 * → "Men's senator suit, forest green". Fabric names (Ankara, Adire…) keep their capital.
 */
const FABRIC_NAME = /^(ankara|adire|aso-oke|aso oke|kente)\b/i;
export function tryonTitle(title: string, audience: Audience, sampleColour?: string | null) {
  const t = title.trim();
  const already = /^(men|women|unisex)(['’]s)?\b/i.test(t);
  const first = FABRIC_NAME.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
  const named = already ? t : `${AUDIENCE_LABEL[audience].replace("’", "'")} ${first}`;
  const colour = sampleColour?.trim();
  const withColour = colour && !named.toLowerCase().includes(colour.toLowerCase()) ? `${named}, ${colour.toLowerCase()}` : named;
  return withColour.slice(0, 120);
}
