import { CheckIcon } from "./icons";

const campaignStatus = {
  draft: { label: "Draft", tone: "neutral" },
  live: { label: "Live", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
} as const;

/** Campaign status as a word on its subtle ground; never colour alone. */
export function CampaignBadge({ status }: { status: string }) {
  const s = campaignStatus[status as keyof typeof campaignStatus] ?? { label: status, tone: "neutral" };
  return (
    <span className={`pw-badge pw-badge--${s.tone}`}>
      {status === "live" && <CheckIcon />}
      {s.label}
    </span>
  );
}
