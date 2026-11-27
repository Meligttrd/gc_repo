import { Suspense } from "react";
import type { Metadata } from "next";
import { TicketsView } from "./tickets-view";

export const metadata: Metadata = { title: "Tickets – Caisse GC" };

export default function TicketsPage() {
  // La journée affichée par défaut dépend de la date du jour : rendu à chaque visite.
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center text-zinc-500">Chargement…</main>}>
      <TicketsView />
    </Suspense>
  );
}
