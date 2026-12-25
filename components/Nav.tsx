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
    <header className="sticky top-0 z-40 border-b border-transparent bg-[var(--bg)]">
      <div className={`mx-auto flex ${pathname?.startsWith("/play") ? "max-w-[86rem]" : "max-w-6xl"} flex-wrap items-center justify-between gap-x-4 px-4 py-1.5 sm:h-12 sm:flex-nowrap sm:py-0`}>
        <Link
          href="/"
          className="flex items-center gap-2 text-xl font-bold"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
            <rect width="24" height="24" rx="6" fill="#9a248f" />
            <circle cx="14" cy="13" r="8" fill="#ea4f4d" />
            <circle cx="14.5" cy="12.5" r="5" fill="#ffc13d" />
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
                className={`rounded-md px-1.5 py-1.5 text-[0.9375rem] sm:text-base sm:px-2.5 sm:py-1 transition-colors ${
                  active
                    ? "font-semibold text-[var(--accent)]"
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
