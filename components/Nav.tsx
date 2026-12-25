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
    <header className="relative z-40">
      <div className={`mx-auto flex ${pathname === "/" || pathname?.startsWith("/play") ? "max-w-[86rem]" : "max-w-6xl"} flex-wrap items-center justify-between gap-x-4 px-4 py-1.5 sm:h-12 sm:flex-nowrap sm:py-0`}>
        <Link
          href="/"
          className="flex items-center gap-2 text-xl font-semibold tracking-[-0.02em]"
        >
          <svg viewBox="0 0 34 24" className="h-6 w-[2.125rem]" aria-hidden>
            <path d="M9 21.5 33 15.2 21 20.8 12 23Z" fill="currentColor" opacity=".28" />
            <circle cx="8" cy="7" r="4.6" fill="currentColor" />
            <path d="M5.8 10.5h4.4c.2 4.300 1.600 7 4.300 9.200.9.800.400 2.300-.8 2.300H2.300c-1.200 0-1.700-1.500-.8-2.300 2.700-2.200 4.100-4.900 4.300-9.200Z" fill="currentColor" />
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
                    ? "font-semibold text-[var(--fg)]"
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
