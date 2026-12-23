import type { ReactNode } from "react";
import Link from "next/link";
import { Wordmark } from "@/components/pw/logo";

/**
 * The customer flow follows the phone's light or dark setting; everything else stays Warm Paper.
 * Campaign pages lead with the designer's brand: PreWear appears only small, in the footer.
 */
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <div data-theme="auto" className="flex flex-1 flex-col bg-page text-ink">
      {children}
      <footer className="flex justify-center px-4 pt-4 pb-8">
        <Link href="/" className="caption flex items-center gap-1.5 text-muted">
          Powered by
          {/* 22 px box: the letters and stitch themselves are about 16 px tall (the SVG has margins). */}
          <Wordmark height={22} className="text-ink" />
        </Link>
      </footer>
    </div>
  );
}
