"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Caisse" },
  { href: "/tickets", label: "Tickets" },
  { href: "/cloture", label: "Clôture" },
] as const;

/** Liens entre les écrans, affichés dans l'en-tête sombre. */
export function AppNav() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1">
      {LINKS.map(({ href, label }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={`rounded-lg px-3 py-1.5 text-sm ${active ? "bg-zinc-700 text-white" : "text-zinc-300 hover:bg-zinc-800"}`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** En-tête des écrans secondaires (Tickets, Clôture). */
export function PageHeader({ shopName }: { shopName?: string }) {
  return (
    <header className="flex items-center gap-3 bg-zinc-900 px-4 py-2 text-white print:hidden">
      <span className="font-semibold">{shopName || "Caisse GC"}</span>
      <AppNav />
    </header>
  );
}
