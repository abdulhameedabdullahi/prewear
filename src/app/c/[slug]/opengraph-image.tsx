import { campaignCard, OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";

export const alt = "A fashion campaign on PreWear: try it on before it’s made.";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return campaignCard(slug);
}
