import Link from "next/link";
import { Wordmark } from "@/components/pw/brand";
import { PlusIcon } from "@/components/pw/icons";

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-line bg-raised">
        <nav className="mx-auto flex max-w-[1200px] items-center justify-between px-4 py-3 sm:px-10">
          <Link href="/dashboard" aria-label="Your campaigns">
            <Wordmark size={24} />
          </Link>
          <Link href="/dashboard/new" className="pw-btn pw-btn--secondary">
            <PlusIcon /> New campaign
          </Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-10 sm:py-12">{children}</main>
    </div>
  );
}
