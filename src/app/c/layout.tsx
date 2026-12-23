import type { ReactNode } from "react";

/** The customer flow follows the phone's light or dark setting; everything else stays Warm Paper. */
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <div data-theme="auto" className="flex flex-1 flex-col bg-page text-ink">
      {children}
    </div>
  );
}
