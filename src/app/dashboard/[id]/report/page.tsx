import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportView } from "./report-view";

export const metadata: Metadata = { title: "Demand report" };

async function Report({ params }: { params: PageProps<"/dashboard/[id]/report">["params"] }) {
  const { id } = await params;
  return <ReportView campaignId={id} />;
}

export default function ReportPage({ params }: PageProps<"/dashboard/[id]/report">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="body flex items-center gap-2 text-muted">
          <span className="pw-loader" aria-hidden="true" /> Loading report…
        </p>
      }
    >
      <Report params={params} />
    </Suspense>
  );
}
