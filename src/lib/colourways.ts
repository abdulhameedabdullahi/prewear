// Colourways: the names designers list (designs.colourways) plus, per name, a colour for the
// on-phone colour preview and an optional real photo (designs.colour_details). Pure.

export type ColourDetail = { name: string; hex: string | null; photo_path: string | null };

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** One entry per colourway name, in the designer's order, matched by name (any case). */
export function detailsFor(colourways: string[], details: unknown): ColourDetail[] {
  const list = Array.isArray(details) ? (details as Partial<ColourDetail>[]) : [];
  return colourways.map((name) => {
    const d = list.find((x) => typeof x?.name === "string" && x.name.toLowerCase() === name.toLowerCase());
    return { name, hex: isHex(d?.hex) ? d!.hex!.toLowerCase() : null, photo_path: typeof d?.photo_path === "string" ? d.photo_path : null };
  });
}
