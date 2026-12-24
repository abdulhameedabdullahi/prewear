"use client";

import { PrinterIcon } from "@/components/pw/icons";

export function PrintButton() {
  return (
    <button className="pw-btn pw-btn--secondary print:hidden" onClick={() => window.print()}>
      <PrinterIcon /> Print
    </button>
  );
}
