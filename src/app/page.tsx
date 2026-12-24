import Link from "next/link";
import { Wordmark } from "@/components/pw/logo";
import { MEASUREMENTS_NOTE, PREVIEW_NOTE, REAL_USE_DEPOSIT, SIMULATED_DEPOSIT } from "@/lib/honesty";

const steps = [
  {
    title: "Share your new designs",
    body: "Add two to five unreleased pieces (Ankara sets, kaftans, agbada, aso-ebi) and send one link on WhatsApp or Instagram.",
  },
  {
    title: "Customers see them on themselves",
    body: "Each customer adds one photo, sees every design on their own body, and tells you if they’d buy it.",
  },
  {
    title: "Make what sells",
    body: "Refundable deposits in naira tell you which design to cut first, in which colours and sizes.",
  },
];

const FAQ: [string, string][] = [
  ["Where does my deposit go?", REAL_USE_DEPOSIT],
  ["Is money moving in this demo?", `No. ${SIMULATED_DEPOSIT}: payments and refunds run in Paystack test mode.`],
  ["Does the try-on show how it will fit?", `${PREVIEW_NOTE} It shows the style on you, made by AI.`],
  ["What happens to my measurements?", MEASUREMENTS_NOTE],
];

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 sm:px-10">
      <header className="flex items-center justify-between py-6">
        <Wordmark height={36} />
        <Link href="/signin" className="pw-btn pw-btn--tertiary">
          Sign in
        </Link>
      </header>

      <main className="flex flex-1 flex-col gap-12 pb-12 lg:gap-16">
        {/* Editorial asymmetry: the headline sits offset on a 12-column grid, with room above it. */}
        <section className="grid gap-6 pt-12 lg:grid-cols-12 lg:pt-24">
          <div className="flex flex-col gap-6 lg:col-span-8 lg:col-start-2">
            <span className="overline text-muted">For Nigerian fashion labels</span>
            <h1 className="display">
              Your customers PreWear it.
              <br />
              <em className="text-accent">You only make what sells.</em>
            </h1>
            <p className="body-lg max-w-xl text-muted">
              Find out which designs your customers will pay for before you cut fabric. Built for labels that sell on
              WhatsApp and Instagram.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/c/demo" className="pw-btn pw-btn--primary">
                See the demo campaign
              </Link>
              <Link href="/signin" className="pw-btn pw-btn--secondary">
                Start a campaign
              </Link>
            </div>
          </div>
        </section>

        <span aria-hidden="true" className="pw-stitch pw-stitch--line" />

        <section aria-labelledby="how" className="grid gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-2 lg:col-span-3">
            <span className="overline text-muted">How it works</span>
            <h2 id="how" className="h2">
              Three steps, one link.
            </h2>
          </div>
          <ol className="grid gap-4 sm:grid-cols-3 lg:col-span-9">
            {steps.map((s, i) => (
              <li key={s.title} className="pw-card">
                <div className="pw-card__body gap-2! p-6!">
                  <span className="collection-no text-gold-text">
                    No. {String(i + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
                  </span>
                  <h3 className="title">{s.title}</h3>
                  <p className="body-sm text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <section aria-labelledby="faq-title" className="flex flex-col gap-4 border-t border-line py-10">
        <h2 id="faq-title" className="h3">
          Questions
        </h2>
        <dl className="flex flex-col gap-5">
          {FAQ.map(([q, a]) => (
            <div key={q} className="flex flex-col gap-1">
              <dt className="title">{q}</dt>
              <dd className="body text-muted">{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <footer className="caption border-t border-line py-6 text-muted">
        Try-ons are AI-generated previews made with Clothsy AI. {PREVIEW_NOTE} {SIMULATED_DEPOSIT}: deposits run in Paystack
        test mode.
      </footer>
    </div>
  );
}
