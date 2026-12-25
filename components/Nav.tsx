"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuthMenu } from "@/components/AuthMenu";
import { isAuthConfigured } from "@/lib/storage/supabase";

const links = [
  { href: "/play", label: "Play" },
  { href: "/puzzles", label: "Puzzles" },
  { href: "/analyze", label: "Analyze" },
  { href: "/openings", label: "Openings" },
  { href: "/dashboard", label: "Dashboard" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-strong)] bg-[var(--panel)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-1.5 sm:h-12 sm:flex-nowrap sm:py-0">
        <Link
          href="/"
          className="flex items-center gap-2 font-[family-name:var(--font-display)] text-xl font-bold"
        >
          <svg viewBox="0 0 16 24" className="h-6 w-4" aria-hidden>
            {/* An isolated-danger buoy: two black balls over a black and red post */}
            <circle cx="8" cy="3" r="3" fill="var(--fg)" />
            <circle cx="8" cy="9.5" r="3" fill="var(--fg)" />
            <path d="M6 13.5h4v3H6zM5 20h6v3H5z" fill="var(--fg)" />
            <path d="M5.6 16.5h4.8l.6 3.5H5z" fill="var(--danger)" />
          </svg>
          Blunder Guard
        </Link>
        <nav className="-mx-2 flex w-[calc(100%+1rem)] flex-wrap items-center justify-between gap-0.5 sm:mx-0 sm:w-auto">
          {links.map((l) => {
            const active = pathname?.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded-[3px] px-1.5 py-1.5 text-[0.9rem] sm:text-base sm:px-2.5 sm:py-1 transition-colors ${
                  active
                    ? "font-bold text-[var(--fg)] underline decoration-2 underline-offset-4"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
          <span
            className={`ml-2 border-l border-[var(--border)] pl-3 ${
              isAuthConfigured() ? "" : "hidden sm:block"
            }`}
          >
            <AuthMenu />
          </span>
        </nav>
      </div>
    </header>
  );
}
