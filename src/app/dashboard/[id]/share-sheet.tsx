"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { CheckIcon, CopyIcon, MessageIcon } from "@/components/pw/icons";

/** F4: WhatsApp share with a prefilled message, copy link, QR code for stories and pop-ups. */
export function ShareSheet({ link, brand, title }: { link: string; brand: string; title: string }) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const message = `${brand} has new designs coming. See them on you before we make them: ${title}. Tap to try them on and reserve yours with a refundable deposit: ${link}`;

  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 1 }).then(setQr);
  }, [link]);

  async function copy() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className="pw-card">
      <div className="pw-card__body flex-col gap-6! p-6! sm:flex-row! sm:items-center">
        <div className="flex flex-1 flex-col gap-4">
          <span className="overline text-muted">Your campaign is live</span>
          <h2 className="h3">Share your link where your customers are.</h2>
          <a
            className="pw-btn pw-btn--primary self-start"
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageIcon /> Share on WhatsApp
          </a>
          <div className="flex gap-2">
            <input className="pw-input body-sm" readOnly value={link} aria-label="Campaign link" />
            <button className="pw-btn pw-btn--secondary shrink-0" onClick={copy}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
        {qr && (
          <figure className="flex flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code for the campaign link" className="size-40 rounded-lg border border-line bg-white p-2" />
            <figcaption className="caption text-muted">For Instagram stories and pop-ups</figcaption>
          </figure>
        )}
      </div>
    </section>
  );
}
