import Link from "next/link";

const steps = [
  {
    title: "Share your new designs",
    body: "Add 2–5 unreleased pieces (Ankara sets, kaftans, agbada, asoebi) and send one link on WhatsApp or Instagram.",
  },
  {
    title: "Customers see them on themselves",
    body: "Each customer uploads one photo and sees every design on their own body, then says if they'd buy it.",
  },
  {
    title: "Make what sells",
    body: "Refundable deposits in naira tell you which design to cut first, in which colours and sizes.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-4 py-12 sm:py-20">
      <header className="flex flex-col gap-5">
        <p className="text-sm font-semibold tracking-widest text-accent uppercase">PreWear</p>
        <h1 className="text-4xl leading-tight font-semibold sm:text-5xl">
          Your customers PreWear it.
          <br />
          You only make what sells.
        </h1>
        <p className="max-w-xl text-lg text-muted">
          Find out which designs your customers will pay for before you cut fabric. Built for Nigerian
          labels that sell on WhatsApp and Instagram.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/c/demo" className="btn-primary">
            Try the demo campaign
          </Link>
          <Link href="/signin" className="btn-ghost">
            Start a campaign
          </Link>
        </div>
      </header>

      <section aria-labelledby="how" className="flex flex-col gap-4">
        <h2 id="how" className="text-xl font-semibold">
          How it works
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="card flex flex-col gap-2">
              <span className="text-sm font-semibold text-gold">Step {i + 1}</span>
              <h3 className="font-semibold">{s.title}</h3>
              <p className="text-sm text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer className="mt-auto text-sm text-muted">
        Try-ons are AI-generated previews powered by Clothsy AI. They show style, not exact fit or fabric.
        Deposits run in Paystack test mode.
      </footer>
    </main>
  );
}
