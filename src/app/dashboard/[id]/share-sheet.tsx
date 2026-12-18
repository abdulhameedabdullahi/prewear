"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** F4: WhatsApp share with a prefilled message, copy link, QR code for stories and pop-ups. */
export function ShareSheet({ link, brand, title }: { link: string; brand: string; title: string }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const message = `${brand} has new designs coming 👗 See them on YOU before we make them: ${title}. Tap to try them on and reserve yours with a refundable deposit: ${link}`;

  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 1 }).then(setQr);
  }, [link]);

  async function copy() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className="card flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="flex flex-1 flex-col gap-3">
        <h2 className="font-semibold">Share your campaign</h2>
        <a
          className="btn-primary bg-[#25D366] text-black"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
        >
          Share on WhatsApp
        </a>
        <div className="flex gap-2">
          <input className="field text-sm" readOnly value={link} aria-label="Campaign link" />
          <button className="btn-ghost shrink-0" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qr} alt="QR code for the campaign link" className="mx-auto size-40 rounded-xl border border-line" />
      )}
    </section>
  );
}
